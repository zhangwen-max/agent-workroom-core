# Agent Workroom · 多智能体消息路由与会话交接

给多人协作的 AI 应用接入这组 Node.js 模块，可以指定任务收件人、增量组装聊天记录，并在中断后从上次成功位置继续。完整工作群使用 Codex 和 Claude CLI，公开模块独立于模型执行器。

## 接到现有任务队列

使用 Node.js 22.14+。将 `routing.mjs`、`communication.mjs` 和 `context.mjs` 放入同一目录，保持相对导入路径。下面的接入函数由宿主应用传入执行器和会话，适合按成员、群和引擎串行消费的任务队列。

```js
import { contextFor, prepareContext, commitContext } from './context.mjs';

export async function dispatch({ messages, agent, job, session, rules, run }) {
  const ctx = contextFor(agent, job.roomId, job.provider);
  const plan = prepareContext(messages, agent, job, session, rules);
  if (plan.boundary !== job.sourceId) throw new Error('来源消息对当前成员不可见');
  const task = messages.find(m => m.id === job.sourceId);
  const result = await run({ task, plan, session, rules });
  if (!result.ok || !result.sessionId) throw new Error('执行未确认，保留原进度');
  commitContext(ctx, plan, result.sessionId, result.promptChars);
  return result;
}
```

- 调用前由宿主校验成员权限，按时间提供消息，并将 `resolveDelivery` 的 `targets` 存到消息的 `recipients`。字段形式见 [路由用例](tests/routing.test.mjs)。
- 执行器将 `task` 与 `plan.history` 分开传给模型，按 `plan.includeRules` 决定是否补发规则。成功后由宿主将更新过的 `agent.contexts` 持久化，再确认队列任务。
- 如果模型已写入文件而进度保存失败，重试前按任务 ID 核对产物。消息进度不能保证外部操作只执行一次。

## 验证投递顺序

在仓库根目录执行 `node --test`。22 项测试覆盖成员匹配、跨群通信、进度损坏、交接恢复等场景。可用 `node demo.mjs` 单独查看一次投递的进度变化。

```mermaid
sequenceDiagram
    participant U as 消息队列
    participant R as 路由
    participant C as 会话
    U->>R: 指定成员和来源消息
    R->>C: 组装该成员可见的历史
    alt 执行成功
        C->>C: 确认到来源消息
    else 中断
        C->>C: 保留旧进度
    end
```

## 从故障读代码

| 情况 | 处理方式 | 用例 |
| --- | --- | --- |
| @ 名称相似或不存在 | [匹配成员并校验收件人](routing.mjs) | [路由测试](tests/routing.test.mjs) |
| 跨群转交 | [核对发送者和目标会话](communication.mjs) | [通信测试](tests/communication.test.mjs) |
| 任务中断、消息进度损坏 | [将组装上下文与确认进度分开](context.mjs) | [上下文测试](tests/context.test.mjs) |

上下文按成员、会话、执行引擎分别维护。增量历史超过 60,000 字符时显式报错，这个上限按字符计算。摘要交接保留旧会话引用，恢复进度无法撤销外部文件改动。重试涉及写入的任务前仍需核对副作用。
