import test from 'node:test';
import assert from 'node:assert/strict';
import {contextFor, prepareContext, commitContext, parseSummary, checkpointContext, restoreContext, HISTORY_BUDGET} from '../context.mjs';
const session = '11111111-1111-4111-8111-111111111111';
const message = (id, extra = {}) => ({id, roomId:'r',sender:'user',content:id,visibility:'group',...extra});
const job = (sourceId, extra = {}) => ({roomId:'r',agentId:'a',provider:'codex',sourceId,...extra});
const summary = {goal:'完成需求', constraints:['不覆盖文件'],decisions:['方案A'],completed:['测试通过'],files:['C:/project/a.mjs'],pending:['验收'],nextSteps:['复核']};

test('增量投递成功确认、不提前消费排队消息、仅规则变更时更新',()=>{
  const agent={id:'a'}, messages=[message('m1'),message('m2'),message('m3')];
  const plan=prepareContext(messages,agent,job('m2'),undefined,'rules');
  assert.deepEqual(plan.history.map(m=>m.id),['m1']); assert.equal(plan.boundary,'m2');
  assert.equal(contextFor(agent,'r','codex').lastMessageId,undefined);
  commitContext(contextFor(agent,'r','codex'),plan,session,100);
  const next=prepareContext(messages,agent,job('m3'),session,'rules');
  assert.deepEqual(next.history,[]);assert.equal(next.includeRules,false);
  assert.equal(prepareContext(messages,agent,job('m3'),session,'changed').includeRules,true);
});
test('群、引擎和定向可见性隔离，不重复自己的输出',()=>{
  const agent={id:'a'},messages=[message('secret',{visibleTo:['b']}),message('other',{roomId:'elsewhere'}),
    message('own',{sender:'a'}),message('public'),message('current')];
  assert.deepEqual(prepareContext(messages,agent,job('current'),undefined,'rules').history.map(m=>m.id),['public']);
  commitContext(contextFor(agent,'r','codex'),{boundary:'public',rulesHash:'x',historyChars:0},session,0);
  assert.equal(contextFor(agent,'r','claude').lastMessageId,undefined);
  assert.equal(contextFor(agent,'elsewhere','codex').lastMessageId,undefined);
});
test('失败不确认进度；首次会话部分执行后重试不丢超过20条的未读消息',()=>{
  const agent={id:'a'},messages=Array.from({length:30},(_,i)=>message('m'+i));
  const context=contextFor(agent,'r','codex');
  prepareContext(messages,agent,job('m29'),undefined,'rules');
  context.pendingSession=session;context.uncertain=true;
  const retry=prepareContext(messages,agent,job('m29'),session,'rules');
  assert.equal(retry.history.length,29);assert.equal(retry.uncertain,true);
  assert.equal(context.lastMessageId,undefined);
});
test('旧会话一次性引入20条后改为增量；不按字符静默截断',()=>{
  const agent={id:'a'},messages=Array.from({length:25},(_,i)=>message('m'+i));
  const plan=prepareContext(messages,agent,job('m24'),session,'rules');
  assert.equal(plan.bootstrap,true);assert.equal(plan.history.length,19);
  commitContext(contextFor(agent,'r','codex'),plan,session,10);
  messages.push(message('m25'));
  assert.deepEqual(prepareContext(messages,agent,job('m25'),session,'rules').history,[]);
  assert.throws(()=>prepareContext([message('large',{content:'x'.repeat(HISTORY_BUDGET)}),message('now')],{id:'a'},job('now'),undefined,'r'),/预算/);
});
test('损坏的消息进度不能静默跳过；新任务正文单独提供',()=>{
  const agent={id:'a'},context=contextFor(agent,'r','codex');context.sessionId=session;context.lastMessageId='missing';
  assert.throws(()=>prepareContext([message('now')],agent,job('now'),session,'rules'),/无法定位/);
  assert.throws(()=>prepareContext([],agent,job('now'),session,'rules'),/来源消息/);
});
test('摘要协议严格校验并禁止转交；摘要过长或不完整不切换',()=>{
  const output={reply:JSON.stringify(summary),send:[],files:[]};
  assert.deepEqual(parseSummary(output),summary);
  for(const bad of [{...output,reply:'not json'},{...output,reply:'{}'},{...output,send:[{to:'b',text:'do'}]},
    {...output,reply:JSON.stringify({...summary,goal:'x'.repeat(17000)})}])assert.throws(()=>parseSummary(bad));
});
test('交接保留旧会话；新会话种入摘要且保留尚未接收的新消息；支持恢复',()=>{
  const agent={id:'a'},context=contextFor(agent,'r','codex');
  const messages=[message('m1'),message('m2'),message('m3')];
  commitContext(context,prepareContext(messages,agent,job('m1'),undefined,'rules'),session,100);
  checkpointContext(context,{summary,session,jobId:'checkpoint'});
  assert.equal(context.sessionId,undefined);assert.equal(context.archives.length,1);
  const next=prepareContext(messages,agent,job('m3'),undefined,'rules');
  assert.deepEqual(next.seed,summary);assert.deepEqual(next.history.map(m=>m.id),['m2']);
  commitContext(context,next,'22222222-2222-4222-8222-222222222222',100);
  assert.equal(restoreContext(context),session);assert.equal(context.lastMessageId,'m1');
  assert.equal(context.retired.length,1);assert.throws(()=>restoreContext(context));
});
