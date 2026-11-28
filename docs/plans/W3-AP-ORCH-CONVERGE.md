# W3-AP-ORCH-CONVERGE — Agent 编排架构收口计划

> **状态**：**done**（2026-11-18）  
> **背景**：历经「Plan 驱动 → 正则意图门禁 → 写节/配图硬闭环 → 阶段状态机 → 智谱单步决策卡」演进，且在 2026-11-16 停用引导型门禁后，编排层存在大量未清理的死门禁、空壳 Tracker、双轨状态以及 1809 行的 `nodes.ts` 上帝函数。  
> **挂载**：[`ENGINEERING_OPTIMIZATION_QUEUE.md`](../ENGINEERING_OPTIMIZATION_QUEUE.md) Phase 24（`W3-AP-ORCH-CONVERGE`）。  
> **原则**：不换 LangGraph，不破坏现有单测与 `trace-bench` / `decision-bench` / `agent-graph` 回放评测，按 4 个原子步骤完成收口。

---

## 1. 收口目标（已全部达成）

1. **零僵尸门禁与空壳 Tracker**：`goal-intents.ts` 移除已脱离生产链路的 11 个引导型门禁与 `shouldSkipPlanner`（从 1518 行缩至 1068 行）；`tool-gates.ts` / `runtime.ts` 移除空壳门禁挂载及无副作用的 `repeatTracker` / `antispamTracker` 强制传参链，删除 `nodes.ts` 中不可达的 `postVerdict.kind === "break"` 死分支。
2. **控制面与状态单轨化**：在 `goal-intents.ts` 统一 `SECTION_NAME_PATTERNS` 章节识别表（导出 `namedDraftSectionKey` 与 `namedWriteActionSectionKey`，统一带否定前缀过滤），供 `turn-decision.ts` 与意图闭合共用；`turnSignals` 收口为以 `AgentGraphState.turnSignals` 为优先权威源。
3. **`nodes.ts` 职责解耦（1809 行 → 905 行）**：将 `toolsNode` 内嵌的「写节前置自动补齐循环」与「写节/出图后置排队钩子」拆分为独立模块 `tool-prereq-runner.ts` 与 `tool-post-hooks.ts`，让 `toolsNode` 回归纯粹的「门禁 → 前置补齐 → 执行 → 后置钩子 → 检查点」主干。
4. **确认执行路径解耦**：将 `run-graph.ts` 中 140 行的 `confirmDecision.approved` 工具执行與实时队列竞态排空逻辑抽离为 `confirm-runner.ts`（`runApprovedConfirmTool`），并补齐确认执行路径的 `toolTrace` 轨迹记录。

---

## 2. 拆分步骤与验收状态

| ID | 标题 | 核心改动文件 | 实际产出 | 状态 |
|----|------|--------------|----------|------|
| `ORCH-CONV-01` | 清理僵尸门禁、空壳 Tracker 与不可达熔断分支 | `goal-intents.ts`, `tool-gates.ts`, `runtime.ts`, `nodes.ts`, `parallel-tools.ts`, `run-graph.ts` | `goal-intents.ts` 1518 → 1068 行；清理 11 个退役门禁及空壳 Tracker 依赖 | **done** 2026-11-18 |
| `ORCH-CONV-02` | 统一章节意图解析与 `turnSignals` 状态单轨化 | `turn-decision.ts`, `goal-intents.ts`, `nodes.ts`, `parallel-tools.ts`, `run-graph.ts` | `SECTION_NAME_PATTERNS` 单一事实源 + 否定前缀保护；`state.turnSignals` 优先 | **done** 2026-11-18 |
| `ORCH-CONV-03` | 拆解 `nodes.ts`：前置补齐与后置钩子外提 | `nodes.ts`, `tool-prereq-runner.ts`, `tool-post-hooks.ts` | `nodes.ts` 1809 → 905 行；抽离 `runToolPrerequisites` 与 `runToolPostHooks` | **done** 2026-11-18 |
| `ORCH-CONV-04` | 收敛 `confirmDecision` 批准执行路径与文档同步 | `run-graph.ts`, `confirm-runner.ts`, `agent-confirm-runner.test.ts`, `docs/domain/agent.md` | `run-graph.ts` 923 → 787 行；补齐确认路径 `toolTrace` + 新增单测 | **done** 2026-11-18 |
