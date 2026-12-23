import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDelivery, historyFor, replyAudience, migratePeerState} from '../routing.mjs';

const agents = ['a','b','c','lead'].map((id,index) => ({id, handle:'ABCD'[index], name:'同事 '+'ABCD'[index]}));
const room = {id:'group',type:'group',members:agents.map(agent=>agent.id)};

test('ordinary group messages reach every peer, with or without a former lead', () => {
  assert.deepEqual(resolveDelivery(room,agents,'大家好'), {targets:['a','b','c','lead'],visibility:'group'});
  assert.deepEqual(resolveDelivery({...room,members:['a','b','c']},agents,'大家好').targets,['a','b','c']);
  assert.equal(resolveDelivery({...room,members:Array.from({length:12},(_,i)=>String(i))},[],'开工').targets.length,12);
});
test('typed mentions and selected chips combine without duplicates', () => {
  assert.deepEqual(resolveDelivery(room,agents,'@A @同事 B 请核对',['a']).targets,['a','b']);
  assert.deepEqual(resolveDelivery(room,agents,'@同事A 请核对').targets,['a']);
  assert.deepEqual(resolveDelivery(room,agents,'@A请核对').targets,['a']);
  assert.deepEqual(resolveDelivery(room,agents,'@所有人 开工').targets,room.members);
});
test('unknown names and invalid selected members never silently broadcast', () => {
  assert.throws(()=>resolveDelivery(room,agents,'@Alice 你好'));
  assert.throws(()=>resolveDelivery(room,agents,'@AB 你好'));
  assert.throws(()=>resolveDelivery(room,agents,'你好',['outside']));
  assert.throws(()=>resolveDelivery(room,agents,'@A @不存在 你好'));
  assert.equal(resolveDelivery(room,agents,'邮件 a@example.com 已收到').visibility,'group');
});
test('direct chat always stays with its one recipient', () => {
  assert.deepEqual(resolveDelivery({...room,type:'direct',members:['a']},agents,'问问 @B'),{targets:['a'],visibility:'direct'});
});
test('directed messages and their replies remain excluded from other peers future context', () => {
  const secret={id:'secret',roomId:'group',sender:'user',content:'PRIVATE',visibility:'direct',visibleTo:['a'],recipients:['a']};
  const reply={roomId:'group',sender:'a',content:'PRIVATE_REPLY',...replyAudience(secret,'a')};
  const publicMessage={roomId:'group',sender:'user',content:'PUBLIC',visibility:'group',visibleTo:null};
  const messages=[secret,reply,publicMessage,{roomId:'other',sender:'user',content:'OTHER_ROOM'}];
  assert.deepEqual(historyFor(messages,'group','b').map(message=>message.content),['PUBLIC']);
  assert.deepEqual(historyFor(messages,'group','a').map(message=>message.content),['PRIVATE','PRIVATE_REPLY','PUBLIC']);
});
test('peer handoff is visible to the sender and receiver, not a third peer', () => {
  const handoff={roomId:'group',sender:'a',content:'CHECK_THIS',visibility:'direct',visibleTo:['a','b'],recipients:['b']};
  const reply={roomId:'group',sender:'b',content:'CHECKED',...replyAudience(handoff,'b')};
  assert.equal(historyFor([handoff,reply],'group','c').length,0);
  assert.equal(historyFor([handoff,reply],'group','a').length,2);
});
test('legacy migration preserves sessions and scopes while removing the privileged lead', () => {
  const state={version:1,agents:[{id:'lead',name:'主控',sessions:{group:'keep-this-session'}}],
    rooms:[{id:'group',type:'group',members:['lead','a']},{id:'dm',type:'direct',title:'主控',members:['lead']}],
    messages:[{sender:'user',rootId:'old',recipients:['a']},{sender:'a',rootId:'old',content:'old-reply'}]};
  migratePeerState(state);
  assert.equal(state.agents[0].name,'同事 D');
  assert.equal(state.agents[0].sessions.group,'keep-this-session');
  assert.equal(state.rooms[0].managerId,null);
  assert.equal(state.rooms[1].title,'同事 D');
  assert.deepEqual(state.messages[1].visibleTo,['a']);
  state.rooms[0].managerId='a';migratePeerState(state);
  assert.equal(state.rooms[0].managerId,'a');
});
