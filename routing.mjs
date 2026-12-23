// Group delivery and model context share the same audience rules.
const unique = values => [...new Set(values)];
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function resolveDelivery(room, agents, content, selected = []) {
  if (room.type === 'direct') return {targets: room.members.slice(0, 1), visibility: 'direct'};
  if (!Array.isArray(selected) || selected.some(id => !room.members.includes(id))) {
    throw new Error('指定的同事不在这个群里，请重新选择。');
  }
  const found = [];
  let remaining = content;
  const aliases = agents.filter(agent => room.members.includes(agent.id)).flatMap(agent =>
    unique([agent.handle, agent.name, agent.name.replace(/\s/g, '')].filter(Boolean))
      .map(alias => ({id: agent.id, alias}))).sort((a, b) => b.alias.length - a.alias.length);
  for (const {id, alias} of aliases) {
    const pattern = new RegExp('(^|[\\s（(，,。:：;；！？!?])@' + escapeRegex(alias) + '(?![a-zA-Z0-9_\\-])', 'giu');
    remaining = remaining.replace(pattern, (_match, before) => {found.push(id); return before;});
  }
  const everyone = /(^|[\s（(，,。:：;；！？!?])@(所有人|全体成员|all)(?![a-zA-Z0-9_\-])/iu;
  const all = everyone.test(remaining);
  remaining = remaining.replace(new RegExp(everyone.source, 'giu'), '$1');
  if (/(^|[\s（(，,。:：;；！？!?])@[^\s@，,。:：;；！？!?）)]+/u.test(remaining)) {
    throw new Error('没有找到这位同事，请从 @ 列表选择后发送。');
  }
  if (all && (selected.length || found.length)) throw new Error('请选择发给所有人，或只 @ 指定同事。');
  const targets = unique([...selected, ...found]);
  return targets.length ? {targets, visibility: 'direct'} : {targets: [...room.members], visibility: 'group'};
}

export function canSeeMessage(message, agentId) {
  if (message.sender === agentId) return true;
  if (Array.isArray(message.visibleTo)) return message.visibleTo.includes(agentId);
  if (message.visibility === 'group') return true;
  if (message.recipients?.length) return message.recipients.includes(agentId);
  return true;
}

export function historyFor(messages, roomId, agentId) {
  return messages.filter(message => message.roomId === roomId && message.sender !== 'system'
    && canSeeMessage(message, agentId)).slice(-20);
}

export function replyAudience(source, agentId) {
  if (source.visibility === 'group') return {visibility: 'group', visibleTo: null};
  return {visibility: 'direct', visibleTo: unique([...(source.visibleTo || source.recipients || []), agentId])};
}

export function migratePeerState(state) {
  const formerLead = state.agents.find(agent => agent.id === 'lead' && agent.name === '主控');
  if (formerLead) Object.assign(formerLead, {name: '同事 D', handle: 'D', avatar: 'D', role: '方案与协作',
    description: '整理方案、推进自己负责的工作；所有同事平级，需要合作时可直接联系其他同事。'});
  if (state.version >= 2) return;
  const sources = new Map(state.messages.filter(message => message.sender === 'user' && message.rootId)
    .map(message => [message.rootId, message]));
  for (const message of state.messages) {
    if (message.visibility) continue;
    const source = sources.get(message.rootId);
    const recipients = message.recipients?.length ? message.recipients : source?.recipients;
    message.visibility = recipients?.length ? 'direct' : 'group';
    message.visibleTo = recipients?.length ? unique([...recipients,
      ...(message.sender !== 'user' && message.sender !== 'system' ? [message.sender] : [])]) : null;
  }
  for (const room of state.rooms) {
    if (room.type === 'direct' && room.members[0] === formerLead?.id) room.title = formerLead.name;
    room.managerId = null;
  }
  state.version = 2;
}
