import {resolveDelivery} from './routing.mjs';
import {contextFor, prepareContext, commitContext} from './context.mjs';

const agent = {id:'a',handle:'A',name:'审校'};
const room = {id:'draft',type:'group',members:['a','b']};
console.log('收件人',resolveDelivery(room,[agent,{id:'b',handle:'B',name:'作者'}],'@A 核对时间线'));
const messages = ['旧稿','本次请求','后续请求'].map(id=>({id,roomId:room.id,sender:'user',content:id,visibility:'group'}));
const job = {roomId:room.id,agentId:'a',provider:'codex',sourceId:'本次请求'};
const plan = prepareContext(messages,agent,job,undefined,'审校规则');
const cursor = contextFor(agent,room.id,job.provider);
console.log('本轮历史',plan.history.map(m=>m.id),'执行前进度',cursor.lastMessageId ?? '无');
// Simulate a successful model response. On failure skip commitContext.
commitContext(cursor,plan,'11111111-1111-4111-8111-111111111111',100);
console.log('成功后进度',cursor.lastMessageId);
