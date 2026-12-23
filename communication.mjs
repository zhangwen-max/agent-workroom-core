// Rebuild membership on every turn; conversations retain separate model sessions.
export function communicationDirectory(state, agentId) {
  const member = id => {
    const agent = state.agents.find(item => item.id === id);
    return agent && {id: agent.id, name: agent.name, role: agent.role};
  };
  return {
    self: member(agentId),
    contacts: state.agents.filter(agent => agent.id !== agentId).map(agent => member(agent.id)),
    rooms: state.rooms.filter(room => room.type !== 'direct' && room.members.includes(agentId))
      .map(room => ({id: room.id, title: room.title, type: room.type, managerId: room.managerId || null,
        members: room.members.map(member).filter(Boolean)})),
  };
}

function resolveOne(items, value, label) {
  const byId = items.find(item => item.id === value);
  if (byId) return byId;
  const matches = items.filter(item => item.name === value || item.title === value || item.handle === value);
  if (matches.length !== 1) throw new Error(`${label}不存在或重名，请使用通讯录中的 ID。`);
  return matches[0];
}

// Pure resolution. Creation of a peer channel, persistence and wakeup are server responsibilities.
export function resolveAgentSend(state, senderId, currentRoomId, send) {
  if (!state.agents.some(agent => agent.id === senderId)) throw new Error('发送成员已被删除。');
  if (!send || typeof send.text !== 'string' || !send.text.trim()) throw new Error('转达正文不能为空。');
  const text = send.text.trim();
  if (text.length > 20000) throw new Error('转达正文最多 20000 字。');
  if (send.to === 'user') {
    const destination=state.rooms.find(room=>room.id===(send.roomId || currentRoomId) && room.members.includes(senderId));
    if (!destination) throw new Error('只能在自己加入的会话中 @用户。');
    return {roomId:destination.id,peer:null,targets:['user'],visibility:'direct',text,notifyUser:true};
  }
  const recipient = send.to && send.to !== 'all'
    ? resolveOne(state.agents, send.to, '收件人') : null;
  if (recipient?.id === senderId) throw new Error('无需向自己转交任务。');
  let room;
  if (send.roomId) {
    room = resolveOne(state.rooms.filter(item => item.type !== 'direct' && item.members.includes(senderId)), send.roomId, '目标群');
  } else {
    const current = state.rooms.find(item => item.id === currentRoomId);
    if (current?.type !== 'direct' && current?.members.includes(senderId)
      && (!recipient || current.members.includes(recipient.id))) room = current;
    else if (recipient) {
      const shared = state.rooms.filter(item => item.type !== 'direct'
        && item.members.includes(senderId) && item.members.includes(recipient.id));
      if (shared.length > 1) throw new Error('你们在多个群中，请用 roomId 指定目标群。');
      room = shared[0];
    }
  }
  if (!room && !recipient) throw new Error('群消息必须指定已加入的目标群。');
  if (room && recipient && !room.members.includes(recipient.id)) throw new Error('收件人不在目标群中。');
  const targets = recipient ? [recipient.id] : room.members.filter(id => id !== senderId && state.agents.some(agent => agent.id === id));
  if (!targets.length) throw new Error('目标群没有其他可接收消息的成员。');
  return {roomId: room?.id || null, peer: room ? null : [senderId, recipient.id], targets,
    visibility: recipient ? 'direct' : 'group', text};
}

export function communicationInstructions(state, agentId, currentRoomId) {
  return [
    `你的成员 ID：${agentId}；当前会话 ID：${currentRoomId}。每个群和单聊的模型会话分别保留，身份与群归属由以下最新通讯录提供。`,
    '你的通讯录和已加入的群（每轮从持久化成员关系刷新；即使当前在单聊，也能去这些群中发消息）：' + JSON.stringify(communicationDirectory(state, agentId)),
    '需要转达、协作或联系同事时，使用最终 JSON 的 send 数组。向某群指定成员发送：{"roomId":"目标群ID","to":"成员ID","text":"实际转达正文"}；向该群所有其他成员发送：{"roomId":"目标群ID","to":"all","text":"正文"}。',
    '仅填写 to 和 text 时，程序优先使用当前群，其次唯一共同群；多个共同群必须明确 roomId；没有共同群时自动建立两位同事的联络会话。所有通讯录中的在职同事均可联系。不得使用用户与你的单聊作为同事收件箱。',
    '用户指定去某群转达时，使用通讯录中的该群 ID 和成员 ID，不要因为当前在单聊就声称找不到同事，也不要让用户提供已经列出的 ID。你只能向自己已加入的群发消息。',
    '只把你在 text 中明确写出的正文送给目标成员，程序不会转发整段单聊。遵照用户要求转达；不要自行公开其他单聊内容。目标成员在目标群的独立会话中接收并回复，其他群的聊天历史不会自动合并。',
    '用户的收件人 ID 是 user。需要用户确认、补充信息、作决定或查看重要交付时，用 send:[{"to":"user","text":"需要用户看的具体事项"}] 明确 @用户，可加 roomId 指定自己加入的群或单聊；此操作只提醒用户，不唤醒同事。也可在最终 JSON 增加 notifyUser:true，把当前 reply 标记为 @用户。普通同事协作、问候和重复进度不要频繁提醒用户。',
    'send 会在本轮结束后由程序实际投递并显示回执。reply 可以说“我会按你的要求转达”，不要在投递前编造“已经收到/已经执行”等结果。仅必要时转交，完成确认与问候不要反复发送。',
  ].join('\n\n');
}
