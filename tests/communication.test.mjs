import test from 'node:test';
import assert from 'node:assert/strict';
import {communicationDirectory, communicationInstructions, resolveAgentSend} from '../communication.mjs';
const state = {
  agents: ['a','b','c','d'].map(id => ({id, name: '同事 '+id.toUpperCase(), handle:id.toUpperCase(),role:'验证'})),
  rooms: [
    {id:'group',title:'需求探索',type:'group',members:['a','b','c']},
    {id:'dm',title:'同事 A',type:'direct',members:['a']},
    {id:'hidden',title:'未加入的群',type:'group',members:['b']},
  ],
};
test('DM prompt contains identity, joined groups and contact IDs without unrelated group metadata', () => {
  const directory = communicationDirectory(state,'a');
  assert.equal(directory.self.id,'a');
  assert.deepEqual(directory.rooms.map(room=>room.id),['group']);
  assert.deepEqual(directory.contacts.map(agent=>agent.id),['b','c','d']);
  const prompt=communicationInstructions(state,'a','dm');
  assert.match(prompt,/需求探索/);assert.match(prompt,/roomId/);assert.ok(!prompt.includes('未加入的群'));
});
test('DM can address a named colleague in a joined group and resolve IDs from names', () => {
  const delivery=resolveAgentSend(state,'a','dm',{roomId:'需求探索',to:'同事 B',text:'  今晚加班  '});
  assert.deepEqual(delivery,{roomId:'group',peer:null,targets:['b'],visibility:'direct',text:'今晚加班'});
  assert.equal(resolveAgentSend(state,'a','dm',{to:'b',text:'正文'}).roomId,'group');
});
test('explicit broadcast wakes every other member and preserves public visibility', () => {
  const delivery=resolveAgentSend(state,'a','dm',{roomId:'group',to:'all',text:'群内通知'});
  assert.deepEqual(delivery.targets,['b','c']);assert.equal(delivery.visibility,'group');
});
test('cannot send to an unjoined group, missing or deleted recipient, self or empty text', () => {
  for(const send of [
    {roomId:'hidden',to:'b',text:'禁止'}, {roomId:'group',to:'missing',text:'禁止'},
    {roomId:'group',to:'d',text:'禁止'}, {to:'a',text:'禁止'}, {to:'b',text:'  '},
    {roomId:'dm',to:'b',text:'禁止'}, {text:'无目标'},
  ]) assert.throws(()=>resolveAgentSend(state,'a','dm',send));
});
test('multiple common groups never silently choose a destination', () => {
  const changed={...state,rooms:[...state.rooms,{id:'second',title:'另一个群',type:'group',members:['a','b']}]};
  assert.throws(()=>resolveAgentSend(changed,'a','dm',{to:'b',text:'正文'}),/多个群/);
  assert.equal(resolveAgentSend(changed,'a','group',{to:'b',text:'正文'}).roomId,'group');
});
test('colleagues without a shared group can establish a peer channel', () => {
  const delivery=resolveAgentSend(state,'a','dm',{to:'d',text:'协作'});
  assert.equal(delivery.roomId,null);assert.deepEqual(delivery.peer,['a','d']);assert.deepEqual(delivery.targets,['d']);
});
test('directory changes immediately with membership/deletion and does not rely on old session memory', () => {
  const changed={...state,rooms:state.rooms.filter(room=>room.id!=='group'),agents:state.agents.filter(agent=>agent.id!=='b')};
  assert.deepEqual(communicationDirectory(changed,'a').rooms,[]);
  assert.ok(!communicationDirectory(changed,'a').contacts.some(agent=>agent.id==='b'));
  assert.throws(()=>resolveAgentSend(changed,'a','dm',{to:'b',text:'旧成员'}));
});

test('同事可以在当前群或单聊提醒用户，不建立同事任务',()=>{
  for(const id of ['group','dm']) {
    const delivery=resolveAgentSend(state,'a',id,{to:'user',text:'需要你确认'});
    assert.equal(delivery.roomId,id);assert.deepEqual(delivery.targets,['user']);assert.equal(delivery.notifyUser,true);
  }
  assert.equal(resolveAgentSend(state,'a','dm',{roomId:'group',to:'user',text:'请看方案'}).roomId,'group');
  for(const id of ['hidden','missing']) assert.throws(()=>resolveAgentSend(state,'a','dm',{roomId:id,to:'user',text:'请看'}));
});
