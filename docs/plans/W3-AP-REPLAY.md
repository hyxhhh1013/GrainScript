# W3-AP-REPLAY：Agent 回放台（先让"偶发"可复现）

> **状态**：规划（2026-10-22 修订）。P0 只加接缝 / 观测 / 用例，**不改业务行为**。  
> **定位**：一条线上空转 = 一条可重放的红用例。能看见，再收口。  
> **挂载**：队列 `W3-AP-REPLAY-01～05`（Phase 23）。  
> **不做（P0）**：改提示词、收工具面、下线决策卡、把多份「当前任务」收成一张卡（那是 Phase 20 的 `W3-AP-PHASE-05/06`）。

---

## 0. 为什么现在做

近 30 天线上：18 个会话 / 335 轮 / **11 个会话有空转病码**（`prod_loop_scan`）：

| 病码 | 会话数 |
|------|--------|
| `gate_bounce`（同一工具被门禁拦 ≥2 次） | 6 |
| `fail_retry`（同一工具连续失败 ≥2 次） | 6 |
| `search_storm`（同一轮检索 ≥6 次） | 3 |
| `antispam_break`（触发空转熔断） | 3 |
| `same_call` / `search_no_gain` / `ping_pong` / `read_repeat` / `long_turn` | 各 1–3 |

两件叠在一起的事：

1. **门禁互拦**：决策卡、计划续跑、意图续跑、反思、撞墙，五套控制器同时推。
2. **上下文没收口**：每一轮喂给模型的不只是用户那一句话，还叠着意图提示、【本轮任务】、旧的【系统】催促、跟聊 hint。模型同时听到好几份「你现在该干什么」。

测试缺口：310 个测试文件、1982 个 `it`，113 个 Agent 测试，**没有一个从图入口跑完整回合**（`agentNode` 只在 pending 短路被测）。`eval:agent` 把手工轨迹喂给断言函数，测的是断言器。

因此每次事故只能翻日志打补丁。P0 先让事故能重放；**看见**一轮喂了几份任务之后，再做状态卡收口。

## 1. 设计原则

1. **P0 行为零变化**：默认 LLM 实现逐行搬运；录制默认关。
2. 用例断言**工具序列与不变量**，不断言正文。
3. 真实论文数据不进仓库：录制落 `data/agent-recordings/`（gitignore）；CI 用合成 seed。
4. 回放不花模型钱、不连 DB、不需要 API key。
5. **事故 cassette 必须同时有 LLM 响应和工具观察**。假工具只给合成剧本用；真实空转按当时观察回放，不能现场编结果。
6. 脚本回放能抓住「同一串工具调用下，门禁/续跑变了」；**抓不住改 prompt 之后模型会换工具**。Prompt 回归留给 P1 live eval，不写进 P0 总验收。

## 2. 任务单

### W3-AP-REPLAY-01：LLM 接缝（0.5–1d）

**新增** `src/lib/agent/core/llm-port.ts`：

```ts
export interface ToolLlmRequest {
  messages: LLMMessage[];
  tools?: AIToolSchema[];
  toolChoice?: "auto" | "none" | "required";
  temperature?: number;
  userId?: string;
  signal?: AbortSignal;
  role?: AgentRole;
}

export interface ToolLlmPort {
  complete(req: ToolLlmRequest): Promise<LLMWithToolsResponse>;
  stream(
    req: ToolLlmRequest,
    onDelta?: (delta: string) => void,
  ): Promise<LLMWithToolsResponse>;
}

/** 默认实现 = 现 callAINonStreamingWithTools / callAIStreamingWithTools，逻辑逐行搬运 */
export const defaultToolLlmPort: ToolLlmPort;
```

**改动点**

| 文件 | 改动 |
|------|------|
| `src/lib/agent/core/llm-tools.ts` | 两个函数体搬进 `defaultToolLlmPort`；原导出委托默认端口 |
| `src/lib/agent/langgraph/nodes.ts` | `agentNode` 用 `agentContext.llm ?? defaultToolLlmPort`；流式退化原样保留 |
| `src/lib/agent/types.ts` | `AgentContext` 增加可选 `llm?: ToolLlmPort` |
| `src/lib/agent/core/turn-decision.ts` | `requestTurnDecision(input, port?)`；默认走 `complete`，20s 超时不变；返回 `{ decision, source, ms }`，fallback 不再静默 |
| `src/lib/agent/langgraph/run-graph.ts` | `options.llm` 透传到 `context.llm`；未传则不设置 |

脚本的第 0 步是 `planNode` 的决策卡（`requestTurnDecision`），然后才是 `agentNode`。漏记这一步，回放第一步就偏。

**不要**用全局 env `AGENT_LLM_PORT=scripted`。端口只通过 `context.llm` 注入，避免 vitest 并行串台。

`generate_outline` / `generate_writing_blueprint` / `write_bilingual_abstract` / `check_consistency` 自己还会 `callAI`。P0 不把它们改成 port；**回放一律走假工具或录好的观察，禁止真实 execute**。

**验收**

- `npx tsc --noEmit` 通过；现有 Agent 测试全绿。
- 注入脚本端口时，`planNode` + `agentNode` 不发生任何网络请求。

### W3-AP-REPLAY-02：每轮 digest（0.5d）

每轮结束追加到 `AgentSession.snapshot.turnDigest`（契约放 `src/contracts/agent-session.ts`，最多 20 条）。

**核心：记下这一轮喂给模型的「当前任务」有几份。** 不改喂法，只记账。`taskCardCount > 1` 就是没收口。

```ts
type TaskCardKind =
  | "user_goal"        // 用户原话
  | "intent_hint"      // 拼进首条 user 的「本轮是写章节」等
  | "turn_task"        // 【本轮任务】
  | "followup_nudge"   // 跟聊 hint
  | "plan_continue"    // 【系统】计划尚有未完成
  | "intent_nudge"     // pickIntentNudge
  | "announce_tool"    // 口头宣布未调用
  | "figure_qa"        // 出图质检续跑
  | "reflect"          // 反思催促
  | "system_other";    // 其它 【系统】/【此前要求】

interface AgentTurnDigest {
  at: string;
  goal: string;                     // 截断 200
  intentKind: string | null;
  decision?: { action: string; source: "llm" | "fallback"; ms?: number };
  phase?: string;
  /** 本轮实际发给模型的任务/催促（扫描 compact 之后的 messages，按前缀分类） */
  taskCards: Array<{ kind: TaskCardKind; text: string }>; // text 截断 120
  taskCardCount: number;            // = taskCards.length；>1 即堆叠
  gateIds: string[];                // 先从 toolTrace.via / reason 归并，不给全部门禁改签名
  nudgeIds: string[];               // 与 taskCards 里续跑类 kind 对齐
  wall?: string;
  systemHash: string;               // sha256(system prompt)，不含 briefing
  toolsHash: string;
  briefingHash?: string;            // 只排障，不参与 cassette 是否匹配
  toolSeq: string[];
}
```

- `run-graph.ts` 在每轮 finalize 前 append。
- 分类只看**这一次 LLM 调用真正发出去的 messages**（`compactAgentMessages` 之后），不是快照里的全量历史。
- 门禁稳定 id **本项不做**：`GateVerdict` 仍是中文 `error`。digest 的 `gateIds` 从现有 `toolTrace.via`（`pre-gate` / `post-gate` / `wall`）+ reason 前缀归并。逐个 `check*` 加 id 另开。
- `prod_session` 与管理端会话详情直接展示 `taskCardCount` 和卡片列表。

**验收**：跑任意一轮，DB 里能看到 digest；同一轮若同时有【本轮任务】和【系统】催促，`taskCardCount ≥ 2`。关闭录制时行为不变。

### W3-AP-REPLAY-03：回放器 + 2 条图级用例（1d）

**新增**

| 文件 | 职责 |
|------|------|
| `src/lib/eval/agent-record.ts` | `AGENT_LLM_RECORD=1` 时包装端口写 NDJSON；脱敏 + 截断 |
| `src/lib/eval/agent-replay.ts` | `createScriptedPort` / `createCassettePort` / `runReplayCase` |
| `src/lib/eval/agent-cases/types.ts` | `AgentCase` 契约 |
| `src/lib/eval/agent-cases/fixtures.ts` | P0 只放 2 条：合成 P1 + 一条 INC 占位（INC 由 04 填） |
| `src/__tests__/eval/agent-graph.eval.test.ts` | 逐条跑，失败输出 case id + 第几次 LLM + 工具序列 + digest.taskCards |

**`runReplayCase` 隔离（硬约束，否则「不连 DB」是空话）**

- 不传 `sessionId`（不走 `saveAgentSessionSnapshot`）
- 注入 `projectBriefing` + `projectSnapshot`，不调用 `refreshAgentProjectContext`
- `phaseMode = off`，不读 `SystemSetting`
- 不拉跨会话记忆 / prior turns
- 工具表替换为假工具或「按 seq 返回录好的观察」；禁止真实 `execute`（也就不会打到工具内部的 `callAI`）
- `context.llm` 注入脚本端口

**事故 cassette（INC 用这个，不用假 execute 编结果）**

```json
{
  "seq": 1,
  "kind": "llm",
  "role": "planner",
  "systemHash": "...",
  "toolsHash": "...",
  "response": { "content": "{...turn decision json...}", "toolCalls": [], "finishReason": "stop" }
}
{
  "seq": 2,
  "kind": "llm",
  "role": "writer",
  "response": { "content": null, "toolCalls": [{ "name": "write_section", "args": {} }], "finishReason": "tool_calls" }
}
{
  "seq": 3,
  "kind": "tool",
  "name": "write_section",
  "result": { "success": false, "error": "...", "data": {} }
}
```

- LLM 步按 `seq` 消费；工具步按调用顺序对齐录好的 `result`。
- `systemHash` / `toolsHash` 不一致记 `mismatches`，默认不中断（`strict: true` 才中断）。**不要**把 briefing 编进匹配 hash。
- 端口耗尽必须抛出：`期望第 N 次调用，但脚本只有 M 步`。
- messages 超过 200KB 时截断旧工具观察，标 `truncated: true`。截断过的 cassette 不能当严格 INC 回放源。

**合成 P1 可用假工具**：复用真实 `ToolDefinition` 的 name / schema，`execute` 返回预设结果，并更新内存快照（章节字数、引用数）。

**P0 只要 2 条**

| id | 场景 | 关键断言 |
|----|------|----------|
| P1 | 诊断卡点（合成） | 先 `inspect_project`；不得首调 `write_section`；证明 harness 能跑通 |
| INC-cmv14bawi | 真实空转 `cmv14bawi0007108qc4sidibh` | 当前代码**必须红**（复现 antispam / same_call / fail_retry）；digest.taskCardCount ≥ 2 |

其余 P2–P7 / R1–R4 **不进 P0**。等 INC 能红之后再补。R3 以后若做，断言集合或 happen-before，不要卡死 `A,A,O,O` 事件交错。

**验收**

- P1 绿。
- INC 在无 key、无 DB、无网络下复现红（不是修绿）。修那条事故是另开 PR，不写进本项。

### W3-AP-REPLAY-04：事故 → 用例导出（0.5d）

新增 `scripts/agent-case-export.ts` + `npm run agent:case:export -- <sessionId>`：

1. 读 `AgentSession`（snapshot、toolTrace、uiTranscript、status）与可选 NDJSON。
2. 还原 seed：简报、章节字数、引用数、大纲 / 蓝图是否存在（**不拷正文**，用 `[脱敏正文 N 字]`）。
3. 还原 turns：按用户消息 / 检查点 / 确认卡切分。
4. 写出完整 cassette：LLM 步 + 工具观察步 + seed + 用户决策。缺 NDJSON 时，LLM 步只能留空并标明 `llmMissing: true`（这种文件不能当严格回放，只当 digest / 工具序对照）。
5. 生成 `expect` 草稿：`mustTools` / `mustNotTools` / `maxToolCalls` / `finalStatus`；外加 `minTaskCardCount`（来自 digest，用于锁「当时没收口」）。
6. 输出 `src/lib/eval/agent-cases/INC-<date>-<n>.ts`，文件头写来源会话 id + 病码。
7. 人工 5 分钟：改标题、确认断言、替换真实题名。

**样板**：先导 `cmv14bawi0007108qc4sidibh`。P0 停在「当前代码红」。定位规则并修好是下一单。

**验收**：一条真实事故无 key / 无 DB 可重放为红；导出脚本对 3 个病会话都能产出可编译用例（允许其中 2 个因缺 LLM 录制而标 `llmMissing`）。

### W3-AP-REPLAY-05：报告 + CI + 文档（0.5d）

- `npm run eval:agent:report`：每条 case 的通过 / 失败、工具数、门禁拒绝数、`taskCardCount`、耗时。
- `npm run check` 保持现状（快）；新增 `npm run check:agent` = `typecheck + eval:agent + eval:agent:graph`。
- husky：`pre-commit` 仍只跑 tsc + lint-staged。`check:agent` 放 `pre-push` 可选，P0 不强制——两条用例稳定后再挂。
- 文档同 commit：
  - `docs/domain/agent.md` 新增「回放台」一节
  - 本文与队列 Phase 23 状态
  - `docs/plans/W3-AP-BEHAVIOR.md`：S0 标明「图级回放已补；手写轨迹仍保留作断言器单测」

## 3. 排期（按半天切）

| 半天 | 内容 | 产出 |
|------|------|------|
| 1 | REPLAY-01 端口（含决策卡） | typecheck 绿，现有测试绿 |
| 2 | REPLAY-02 digest（含 taskCards） | 一轮能看见喂了几份任务 |
| 3 | REPLAY-03 隔离 harness + 录制 | P1 绿 |
| 4 | REPLAY-04 导出真实事故 | INC 红 |
| 5 | REPLAY-05 报告 + 文档 | 收口 P0 |

合计约 2.5～3 天。原先「10 条黄金剧本」从 P0 拿掉。

## 4. 总验收

- [ ] 一条命令重放历史事故：不需要 API key、不需要 DB、不发网络请求
- [ ] 该事故在当前代码上是红的（复现，不是修好）
- [ ] 改门禁允许/拒绝，或多注入一条续跑催促，能指出哪条用例变红
- [ ] **不要求**改 prompt 文案后脚本用例变红
- [ ] 线上会话详情含每轮 digest；能直接看到 `taskCardCount` 和各卡片原文
- [ ] P0 期间业务行为零变化（对比一周线上病码率不升高）

## 5. 边界（P0 不做）

- 不把多份任务收成一张卡（`W3-AP-PHASE-05/06`，P0 之后立刻做）
- 不给全部门禁加稳定 id
- 不补 P2–P7 / R1–R4
- 不修 INC 对应的线上行为
- 不做夜间 live eval
- 不收窄工具面、不下线决策卡
- 不重构 `goal-intents.ts`、不改任何 prompt 文案
- 不引入新测试框架

## 6. 风险与对策

| 风险 | 对策 |
|------|------|
| 真实论文数据进仓库 | 录制目录 gitignore；CI 只用合成 seed；导出默认脱敏 |
| 只录 LLM、工具结果是假的，事故对不上 | INC 必须带 recorded observation；假工具仅 P1 |
| 回放仍连 DB | `runReplayCase` 硬约束：无 sessionId、注入快照、phase off、假工具 |
| 改 prompt 测不出来 | 诚实写进原则第 6 条；P1 live eval 再管 |
| 录制体积大 | 只存解析后结果；messages 截断旧观察；单会话上限 20MB |
| 端口改造引入行为差异 | 默认实现逐行搬运；对照测试「同一请求两端口结果一致」 |

## 7. 与既有计划的关系

- **Phase 20（`W3-AP-PHASE-05/06`）**：上下文收口已落地，开关 `AGENT_PHASE_CARD` 默认关。开时每轮 LLM 只看到一张【当前状态】；digest 对照基线是 `P1_CARD`（非 user_goal 的任务卡 = 1）。
- **`W3-AP-BEHAVIOR` S0**：把「mock LLM 或录制轨迹」补成真正的图级回放，而不是再堆手写黄金剧本。
- **`W3-AP-QNEXT-05`（门禁审计）**：解除 blocked 的条件是「有 eval 证明误拦」；本计划提供手段，P0 先有 1 条 INC。
- **Phase 21 质量中心**：不联动。

## 8. 后续（P1 / P2，另行排期）

- **P1 · 上下文收口**：`W3-AP-PHASE-05/06` 已落地（默认关）。线上打开后新会话 digest 中非 user_goal 的任务卡应为 1；INC 回放在收口后仍能说明「以前为什么红」。
- **P1 · 补黄金剧本**：P2–P7 / R1–R4，在 harness 已被 INC 打红之后再写。
- **P1 · live eval**：同一剧本真模型 N=10，断言不变量；这才管 prompt 回归。
- **P2**：`PHASE_TOOLSETS` enforce；决策卡降级为 NLU + 歧义追问；gate 稳定 id；`intent × tool` 矩阵。
