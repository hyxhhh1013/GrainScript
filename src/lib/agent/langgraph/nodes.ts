import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentSSEEvent } from "@/contracts/agent";
import type { AgentToolTrace } from "@/contracts/agent-session";
import { isWriteSectionSettled } from "@/contracts/writing-qa";
import { attachmentReadGap } from "@/lib/agent/attachment-read-gate";
import { buildToolConfirmMessage } from "@/lib/agent/hitl/confirm-message";
import {
  buildClarifyCheckpoint,
  buildConfigCheckpoint,
  revokeApprovedKind,
  shouldPauseForConfigConfirm,
} from "@/lib/agent/core/checkpoints";
import { isConfirmGranted } from "@/lib/agent/core/confirm-grant";
import {
  compactAgentMessages,
  estimateTokens,
  sanitizeToolMessageProtocol,
} from "@/lib/agent/core/context-compact";
import {
  parseLiteratureImportTarget,
  pickIntentNudge,
  pickIntentStopAsk,
  runLandedSectionWrite,
  sumImportedCount,
  type IntentClosureContext,
} from "@/lib/agent/core/goal-intents";
import { defaultToolLlmPort } from "@/lib/agent/core/llm-port";
import {
  applySteer,
  buildPhaseStateCard,
  stripSteerFromLlmView,
} from "@/lib/agent/core/phase-card";
import {
  advancePlanAfterTool,
  buildAnnounceToolNudge,
  buildContinueNudge,
  getFocusSubtask,
  markFocusRunning,
  shouldResetPlanContinueCount,
  thoughtAnnouncesUnfinishedTool,
} from "@/lib/agent/core/plan-progress";
import {
  buildAgentBriefingMessage,
  buildAgentSystemPrompt,
} from "@/lib/agent/core/prompts";
import { analyzeReflection, MAX_REFLECT_ROUNDS } from "@/lib/agent/core/reflect";
import { shouldRequestConfirmation } from "@/lib/agent/core/safety";
import {
  findTool,
  parseToolArgs,
  toolsToOpenAISchema,
} from "@/lib/agent/core/tool-registry";
import { selectToolsForTurn } from "@/lib/agent/core/tool-groups";
import {
  appendGoalDecisions,
  formatTurnTask,
  isDataReadingCorrection,
  isMeasuredIndicatorCorrection,
  requestTurnDecision,
} from "@/lib/agent/core/turn-decision";
import {
  decideAfterWall,
  gateBounceQuestion,
  resolveLlmToolRequest,
} from "@/lib/agent/core/wall-policy";
import { buildIngestConfirmParams } from "@/lib/agent/hitl/data-confirm";
import {
  buildFigureQaContinueNudge,
  FIGURE_BRIEF_QUESTION,
  isChartQaBlocked,
  pendingFigureRedraw,
  shouldPauseForFigureBrief,
} from "@/lib/agent/figures/figure-loop";
import { buildImportReferenceConfirmParams } from "@/lib/agent/hitl/import-confirm";
import {
  allParallelSafe,
  runParallelReads,
} from "@/lib/agent/langgraph/parallel-tools";
import { getAgentGraphRuntime } from "@/lib/agent/langgraph/runtime";
import {
  MAX_INTENT_CONTINUES,
  MAX_PLAN_CONTINUES,
  observationsThisRun,
  shouldContinuePlanWork,
  type AgentGraphStateType,
} from "@/lib/agent/langgraph/state";
import {
  evaluatePhaseGate,
  evaluatePostGates,
  evaluatePreGates,
  type PreGateInput,
} from "@/lib/agent/langgraph/tool-gates";
import { runToolPostHooks } from "@/lib/agent/langgraph/tool-post-hooks";
import {
  buildPrereqCheckpoint,
  runToolPrerequisites,
} from "@/lib/agent/langgraph/tool-prereq-runner";
import { formatToolObservationForLlm } from "@/lib/agent/session/observation-memory";
import { isProjectMutatingTool } from "@/lib/agent/project-mutated";
import {
  markAgentProjectDirty,
  refreshAgentProjectContext,
} from "@/lib/agent/project-refresh";
import { syncWorkMemoryBriefing } from "@/lib/agent/session/session-memory";
import { makeToolTrace, type AgentToolTraceVia } from "@/lib/agent/session/tool-trace";
import type { ParsedToolCall, ToolObservation } from "@/lib/agent/types";
import { formatWorkMemoryBlock } from "@/lib/agent/session/work-memory";
import { createLogger } from "@/lib/logger";

const log = createLogger("agent-nodes");

export { buildPrereqCheckpoint };

export async function planNode(
  state: AgentGraphStateType,
  config: LangGraphRunnableConfig,
): Promise<Partial<AgentGraphStateType>> {
  const { agentContext } = getAgentGraphRuntime(config.configurable);
  const events: AgentSSEEvent[] = [{ type: "agent/status", status: "planning" }];

  if (agentContext.signal.aborted) {
    return {
      events: [...events, { type: "agent/status", status: "cancelled" }],
      finished: true,
    };
  }

  try {
    if (
      shouldPauseForConfigConfirm({
        goal: state.goal,
        intentKind: state.intentKind,
        hasPaperConfig: Boolean(agentContext.projectSnapshot?.hasPaperConfig),
        approvedKinds: state.approvedCheckpointKinds ?? [],
      })
    ) {
      const checkpoint = buildConfigCheckpoint();
      events.push({ type: "agent/checkpoint", checkpoint });
      events.push({ type: "agent/status", status: "awaiting_checkpoint" });
      return {
        events,
        awaitingCheckpoint: checkpoint,
        finished: true,
        messages: [
          {
            role: "assistant",
            content: "等待用户确认论文配置后再继续。",
          },
        ],
      };
    }

    const recorded = appendGoalDecisions(agentContext.workMemory, state.goal);
    if (recorded.changed && recorded.memory) {
      agentContext.workMemory = recorded.memory;
      agentContext.projectBriefing = syncWorkMemoryBriefing(
        agentContext.projectBriefing ?? "",
        formatWorkMemoryBlock(recorded.memory),
      );
    }
    const snap = agentContext.projectSnapshot;
    const decided = await requestTurnDecision(
      {
        goal: state.goal,
        intentKind: state.intentKind ?? agentContext.intentKind ?? null,
        decisions: (agentContext.workMemory?.decisions ?? []).map((item) => item.text),
        nextSection: snap?.nextWriteHint?.sectionKey ?? null,
        nextPath: snap?.nextWriteHint?.subsectionPath ?? null,
        hasOutline: (snap?.outline?.trim().length ?? 0) >= 20,
        hasBlueprint: Boolean(snap?.hasWritingBlueprint),
        entryMode: snap?.agentEntryMode ?? null,
        paperMode: snap?.mode ?? null,
        claimCount: snap?.dataClaims.length ?? 0,
      },
      agentContext.llm,
    );
    agentContext.lastTurnDecision = {
      action: decided.decision.action,
      source: decided.source,
      ms: decided.ms,
    };
    const resolvedIntent =
      decided.source === "llm" && decided.decision.intent !== undefined
        ? decided.decision.intent
        : state.intentKind;
    if (decided.source === "llm" && decided.decision.intent !== undefined) {
      if (decided.decision.intent !== state.intentKind) {
        log.info("intent decision override", {
          goal: state.goal.slice(0, 80),
          regexIntent: state.intentKind,
          llmIntent: decided.decision.intent,
          action: decided.decision.action,
        });
      }
      agentContext.intentKind = decided.decision.intent;
    }
    agentContext.lastTurnTaskText = formatTurnTask(decided.decision);
    events.push({ type: "agent/status", status: "thinking" });
    return {
      plan: null,
      intentKind: resolvedIntent,
      events,
      messages: agentContext.phaseCardEnabled
        ? []
        : [{ role: "user", content: agentContext.lastTurnTaskText }],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "规划失败";
    return {
      error: message,
      events: [...events, { type: "agent/error", error: message }],
      finished: true,
    };
  }
}

const LANDED_CHANGE_TOOLS = new Set([
  "refine_content",
  "update_paper_config",
  "generate_outline",
  "write_bilingual_abstract",
  "import_reference",
  "generate_chart",
  "plot_peak_stack",
  "plot_panel_grid",
  "plot_curve_overlay",
  "draft_mechanism_figure",
  "illustrate_mechanism_figure",
  "apply_revision_item",
  "generate_writing_blueprint",
]);

/**
 * 本轮是否已经动过稿。
 * write_section 被质检拦住（blocked）也算收口，避免「没落地，请再写一节」把同一节打成循环。
 * 配图 QA block 仍不算落地。
 */
export function countsAsLandedMutation(obs: {
  tool: string;
  success: boolean;
  data?: unknown;
}): boolean {
  if (!obs.success) return false;
  if (obs.tool === "write_section") return isWriteSectionSettled(obs.data);
  if (!LANDED_CHANGE_TOOLS.has(obs.tool)) return false;
  return !isChartQaBlocked(obs.data);
}

export async function agentNode(
  state: AgentGraphStateType,
  config: LangGraphRunnableConfig,
): Promise<Partial<AgentGraphStateType>> {
  if (state.error || state.finished) {
    return {};
  }

  const runtime = getAgentGraphRuntime(config.configurable);
  const { agentContext, tools } = runtime;
  const events: AgentSSEEvent[] = [];

  if (agentContext.signal.aborted) {
    return {
      events: [{ type: "agent/status", status: "cancelled" }],
      finished: true,
    };
  }

  // 检查点/确认续跑：快照里已有待执行工具时直接放行，勿再调 LLM 覆盖 pending
  if (state.pendingToolCalls.length > 0) {
    return {
      events: [{ type: "agent/status", status: "executing" }],
    };
  }

  const nextIteration = state.iteration + 1;
  agentContext.budget.currentIteration = nextIteration;

  if (nextIteration > agentContext.budget.maxIterations) {
    return { iteration: nextIteration, finished: true, events };
  }

  events.push({ type: "agent/status", status: "thinking" });
  runtime.emitLiveEvent?.({ type: "agent/status", status: "thinking" });

  const plan = state.plan ? markFocusRunning(state.plan) : null;
  const extraMessages: AgentGraphStateType["messages"] = [];
  let turnSignals = state.turnSignals ?? agentContext.turnSignals ?? [];

  const candidateTools =
    state.restrictToolsOnce && state.restrictToolsOnce.length > 0
      ? tools
      : selectToolsForTurn(tools, {
          intentKind: state.intentKind,
          goal: state.goal,
        });
  const llmRequest = resolveLlmToolRequest(candidateTools, state.restrictToolsOnce);
  const cardOn = Boolean(agentContext.phaseCardEnabled);
  const systemPrompt = buildAgentSystemPrompt(llmRequest.tools, state.intentKind, {
    phaseCard: cardOn,
  });
  const briefingMsg = buildAgentBriefingMessage(agentContext.projectBriefing);
  const card = cardOn
    ? buildPhaseStateCard({
        phaseState: agentContext.phaseState,
        turnSignals,
        intentKind: state.intentKind,
        turnTask: agentContext.lastTurnTaskText,
      })
    : null;
  const overheadTokens =
    estimateTokens(systemPrompt)
    + (briefingMsg ? estimateTokens(briefingMsg.content) : 0)
    + (card ? estimateTokens(card.content) : 0);
  const compacted = compactAgentMessages(state.messages, { overheadTokens });
  const history = sanitizeToolMessageProtocol(
    cardOn ? stripSteerFromLlmView(compacted) : compacted,
  );
  const llmMessages = [
    { role: "system" as const, content: systemPrompt },
    ...(briefingMsg ? [briefingMsg] : []),
    ...(card ? [card] : []),
    ...history,
    ...extraMessages,
  ];
  agentContext.lastLlmMessages = llmMessages;

  const llm = agentContext.llm ?? defaultToolLlmPort;
  const llmReq = {
    messages: llmMessages,
    tools: toolsToOpenAISchema(llmRequest.tools),
    toolChoice: llmRequest.toolChoice,
    signal: agentContext.signal,
    userId: agentContext.userId,
    temperature: 0.3,
  };

  let response;
  try {
    try {
      response = await llm.stream(llmReq, (delta) => {
        if (!delta) return;
        runtime.emitLiveEvent?.({ type: "agent/thought_delta", content: delta });
      });
      const degenerate =
        (!response.content && response.toolCalls.length === 0)
        || response.toolCalls.some((tc) => !tc.name);
      if (degenerate) {
        response = await llm.complete(llmReq);
      }
    } catch (streamErr) {
      if (agentContext.signal.aborted) throw streamErr;
      response = await llm.complete(llmReq);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "LLM 调用失败";
    return {
      iteration: nextIteration,
      error: message,
      events: [...events, { type: "agent/error", error: message }],
      finished: true,
      messages: [...extraMessages, { role: "user", content: `[System error] ${message}` }],
      plan: plan ?? state.plan,
      ...(llmRequest.clearRestrict ? { restrictToolsOnce: null } : {}),
    };
  }

  const updates: Partial<AgentGraphStateType> = {
    iteration: nextIteration,
    events,
    messages: extraMessages,
    plan: plan
      ? { ...plan, focusSubtaskId: getFocusSubtask(plan)?.id ?? null }
      : state.plan,
    ...(llmRequest.clearRestrict ? { restrictToolsOnce: null } : {}),
  };

  if (response.toolCalls.length > 0) {
    updates.messages = [
      ...extraMessages,
      {
        role: "assistant",
        content: response.content ?? "",
        tool_calls: response.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function" as const,
          function: {
            name: tc.name,
            arguments: tc.rawArgs ?? JSON.stringify(tc.args ?? {}),
          },
        })),
      },
    ];
    if (response.content) {
      updates.finalThought = response.content;
      events.push({ type: "agent/thought", content: response.content });
    }
  } else if (response.content) {
    updates.finalThought = response.content;
    updates.messages = [...extraMessages, { role: "assistant", content: response.content }];
    events.push({ type: "agent/thought", content: response.content });
  }

  if (response.toolCalls.length === 0) {
    const canContinue = shouldContinuePlanWork({
      plan,
      iteration: nextIteration,
      planContinueCount: state.planContinueCount + 1,
      toolSummaries: state.toolSummaries,
      maxIterations: agentContext.budget.maxIterations,
      observations: state.observations,
    });

    updates.pendingToolCalls = [];

    const observations = state.observations;
    const thisRun = observationsThisRun(observations, state.intentObsOffset);
    const searchedOk = thisRun.some(
      (o) =>
        (o.tool === "search_external" || o.tool === "search_knowledge")
        && o.success,
    );
    const importCount = sumImportedCount(thisRun);
    const importTarget = parseLiteratureImportTarget(state.goal);
    const refTotal = agentContext.projectSnapshot?.references?.length ?? 0;
    const wroteOk = runLandedSectionWrite(thisRun);

    const intentCtx: IntentClosureContext = {
      goal: state.goal,
      observations,
      intentKind: state.intentKind,
      searchedOk,
      importCount,
      importTarget,
      refTotal,
      wroteOk,
    };

    const canIntentContinue = state.planContinueCount < MAX_INTENT_CONTINUES;
    const intentNudge = !canIntentContinue ? null : pickIntentNudge(intentCtx);
    const figureQaPending = pendingFigureRedraw(observations, state.intentObsOffset);
    const canFigureQaContinue =
      Boolean(figureQaPending)
      && nextIteration < agentContext.budget.maxIterations;

    const pushContinue = (code: string, text: string) => {
      const msgs = [...(updates.messages ?? extraMessages)];
      turnSignals = applySteer(cardOn, turnSignals, msgs, code, text);
      agentContext.turnSignals = turnSignals;
      updates.messages = msgs;
      updates.turnSignals = turnSignals;
    };

    if (canFigureQaContinue && figureQaPending) {
      updates.finished = false;
      updates.planContinueCount = state.planContinueCount + 1;
      pushContinue("figure_continue", buildFigureQaContinueNudge(figureQaPending.imageUrl));
      events.push({ type: "agent/status", status: "executing" });
    } else if (canContinue && plan) {
      updates.finished = false;
      updates.planContinueCount = state.planContinueCount + 1;
      pushContinue("plan_continue", buildContinueNudge(plan));
      events.push({ type: "agent/plan", plan: updates.plan! });
    } else if (intentNudge && state.toolSummaries.length > 0) {
      updates.finished = false;
      updates.planContinueCount = state.planContinueCount + 1;
      pushContinue("intent_continue", intentNudge);
    } else {
      const announced = thoughtAnnouncesUnfinishedTool(response.content, thisRun);
      const canInternalContinue = state.planContinueCount < MAX_PLAN_CONTINUES;
      let internalNudge: { code: string; text: string } | null = null;
      if (canInternalContinue && announced) {
        internalNudge = { code: "announce_tool", text: buildAnnounceToolNudge(announced) };
      } else if (canInternalContinue) {
        const execWords =
          /(改|修|调整|优化|更新|修正|refine|执行|按方案|开始|动手|补|删|插入|替换|生成|重写|重画|润色|扩展|处理|弄|配图)/i;
        const writeObs =
          state.intentKind === "draft" || state.intentKind === "review_write"
            ? thisRun
            : observations;
        const landedWrite = writeObs.some((o) => countsAsLandedMutation(o));
        if (writeObs.length > 0 && !landedWrite && isDataReadingCorrection(state.goal)) {
          internalNudge = {
            code: "data_reading_correction",
            text:
              "用户在改数据读法。请按这次口径重新 ingest_project_data，空白不要写成 0。"
              + "不要出大纲，不要写章节。",
          };
        } else if (writeObs.length > 0 && !landedWrite && isMeasuredIndicatorCorrection(state.goal)) {
          internalNudge = {
            code: "measured_indicator_correction",
            text:
              "用户在改大纲里没测的指标。请直接 generate_outline，只保留已入库的测定项目。"
              + "不要再追问处理和时间点，也不要 write_section。",
          };
        } else if (
          (execWords.test(state.goal)
            || state.intentKind === "draft"
            || state.intentKind === "review_write")
          && writeObs.length > 0
          && !landedWrite
        ) {
          internalNudge = {
            code: "unlanded_write",
            text:
              "这是需要实际改动的任务（写章节/改内容），但你还没落地任何修改。"
              + "若指令有歧义或需要确认修改范围，请调用 ask_user 向用户确认；否则请直接用 write_section / refine_content 落地写，"
              + "并给出下一步。",
          };
        }
      }

      if (internalNudge) {
        updates.finished = false;
        updates.planContinueCount = state.planContinueCount + 1;
        pushContinue(internalNudge.code, internalNudge.text);
      } else {
        updates.finished = true;
        const hint = pickIntentStopAsk(intentCtx);
        if (hint) {
          if (updates.finalThought) {
            updates.finalThought = `${updates.finalThought}${hint}`;
            updates.messages = [
              ...(updates.messages ?? extraMessages).filter((m) => m.role !== "assistant"),
              { role: "assistant", content: updates.finalThought },
            ];
          } else {
            updates.finalThought = hint.trim();
            updates.messages = [
              ...(updates.messages ?? extraMessages),
              { role: "assistant", content: updates.finalThought },
            ];
            events.push({ type: "agent/thought", content: updates.finalThought });
          }
        }
      }
    }
    return updates;
  }

  updates.pendingToolCalls = response.toolCalls;
  if (shouldResetPlanContinueCount(response.toolCalls.map((c) => c.name))) {
    updates.planContinueCount = 0;
  }
  if (updates.plan) {
    events.push({ type: "agent/plan", plan: updates.plan });
  }
  return updates;
}

export async function toolsNode(
  state: AgentGraphStateType,
  config: LangGraphRunnableConfig,
): Promise<Partial<AgentGraphStateType>> {
  if (state.error || state.finished || state.pendingToolCalls.length === 0) {
    return { pendingToolCalls: [] };
  }

  const runtime = getAgentGraphRuntime(config.configurable);
  const { agentContext, tools } = runtime;
  if (allParallelSafe(state.pendingToolCalls, tools)) {
    return await runParallelReads(state, runtime);
  }
  const events: AgentSSEEvent[] = [{ type: "agent/status", status: "executing" }];
  const newMessages: AgentGraphStateType["messages"] = [];
  const cardOn = Boolean(agentContext.phaseCardEnabled);
  let turnSignals = state.turnSignals ?? agentContext.turnSignals ?? [];
  const setTurnSignals = (next: typeof turnSignals) => {
    turnSignals = next;
    agentContext.turnSignals = next;
  };
  const steer = (code: string, text: string) => {
    setTurnSignals(applySteer(cardOn, turnSignals, newMessages, code, text));
  };
  const newSummaries: string[] = [];
  const newObservations: ToolObservation[] = [];
  const newTrace: AgentToolTrace[] = [];
  const trace = (
    toolName: string,
    ok: boolean,
    extra?: { reason?: string | null; via?: AgentToolTraceVia; ms?: number },
  ) => {
    newTrace.push(
      makeToolTrace({
        tool: toolName,
        ok,
        intentKind: state.intentKind ?? null,
        reason: extra?.reason,
        via: extra?.via,
        ms: extra?.ms,
      }),
    );
  };
  let reflectReset = false;
  let toolCallCount = state.toolCallCount;
  let error: string | null = null;
  let finished = false;
  let plan = state.plan;
  let grantedConfirm = state.grantedConfirm ?? null;

  let consecutiveGateRejects = 0;
  const recentGateReasons: string[] = [];

  /** 门禁失败统一记录：摘要 + 标准 tool 消息 + SSE observation + 计划标记失败。连续两次停下。 */
  const rejectGate = (
    toolCall: Pick<ParsedToolCall, "id" | "name">,
    gateError: string,
  ): Partial<AgentGraphStateType> | null => {
    const toolName = toolCall.name;
    trace(toolName, false, { reason: gateError, via: "pre-gate" });
    newSummaries.push(`[${toolName}] 失败: ${gateError}`);
    newMessages.push({
      role: "tool",
      tool_call_id: toolCall.id,
      name: toolName,
      content: `Tool result (${toolName}):\n${gateError}`,
    });
    events.push({
      type: "agent/observation",
      tool: toolName,
      result: { success: false, error: gateError },
      error: gateError,
    });
    plan = advancePlanAfterTool(plan, toolName, false);
    consecutiveGateRejects += 1;
    recentGateReasons.push(`${toolName}: ${gateError}`.slice(0, 240));
    const wall = decideAfterWall({
      kind: "gate_bounce",
      hits: consecutiveGateRejects,
      question: gateBounceQuestion(recentGateReasons),
    });
    if (wall.kind !== "ask") return null;
    trace("gate_bounce", false, { reason: wall.reason, via: "pre-gate" });
    const checkpoint = buildClarifyCheckpoint(wall.question);
    events.push({ type: "agent/checkpoint", checkpoint });
    events.push({ type: "agent/status", status: "awaiting_checkpoint" });
    return {
      pendingToolCalls: [],
      toolCallCount,
      toolSummaries: newSummaries,
      observations: newObservations,
      messages: newMessages,
      events,
      plan,
      toolTrace: newTrace,
      awaitingCheckpoint: checkpoint,
      finished: true,
    };
  };

  const toolQueue: ParsedToolCall[] = [...state.pendingToolCalls];
  for (let tcIdx = 0; tcIdx < toolQueue.length; tcIdx++) {
    const toolCall = toolQueue[tcIdx];
    if (!toolCall) continue;
    if (agentContext.budget.toolCallCount >= agentContext.budget.maxToolCalls) {
      error = `单次任务最多调用 ${agentContext.budget.maxToolCalls} 次工具`;
      events.push({ type: "agent/error", error });
      trace(toolCall.name, false, { reason: error, via: "budget" });
      finished = true;
      break;
    }

    const tool = findTool(tools, toolCall.name);
    if (!tool) {
      const msg = `未知工具: ${toolCall.name}`;
      trace(toolCall.name, false, { reason: msg, via: "unknown" });
      newSummaries.push(`[${toolCall.name}] 失败: ${msg}`);
      newMessages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        name: toolCall.name,
        content: `Tool result (${toolCall.name}):\n${msg}`,
      });
      events.push({
        type: "agent/observation",
        tool: toolCall.name,
        result: { success: false, error: msg },
        error: msg,
      });
      newObservations.push({ tool: toolCall.name, success: false, error: msg });
      continue;
    }

    if (toolCall.parseError) {
      const msg = toolCall.parseError;
      trace(toolCall.name, false, { reason: msg, via: "fail" });
      newSummaries.push(`[${toolCall.name}] 失败: ${msg}`);
      newMessages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        name: toolCall.name,
        content: `Tool result (${toolCall.name}):\n${msg}`,
      });
      events.push({
        type: "agent/observation",
        tool: toolCall.name,
        result: { success: false, error: msg },
        error: msg,
      });
      newObservations.push({ tool: toolCall.name, success: false, error: msg });
      continue;
    }

    let params = parseToolArgs(toolCall.args);

    if (
      shouldPauseForFigureBrief({
        toolName: tool.name,
        params,
        goal: state.goal,
        messages: [...state.messages, ...newMessages],
      })
    ) {
      const checkpoint = buildClarifyCheckpoint(FIGURE_BRIEF_QUESTION);
      events.push({
        type: "agent/action",
        tool: "ask_user",
        params: { question: FIGURE_BRIEF_QUESTION, figureBrief: true },
      });
      events.push({
        type: "agent/observation",
        tool: "ask_user",
        result: {
          success: true,
          summary: "出图前需确认版式与个性化要点",
          data: { needClarification: true, question: FIGURE_BRIEF_QUESTION },
        },
      });
      newObservations.push({
        tool: "ask_user",
        success: true,
        data: { needClarification: true, question: FIGURE_BRIEF_QUESTION, figureBrief: true },
      });
      events.push({ type: "agent/checkpoint", checkpoint });
      events.push({ type: "agent/status", status: "awaiting_checkpoint" });
      return {
        pendingToolCalls: toolQueue.slice(tcIdx),
        toolCallCount,
        toolSummaries: newSummaries,
        observations: newObservations,
        messages: newMessages,
        events,
        plan,
        toolTrace: newTrace,
        awaitingCheckpoint: checkpoint,
        finished: true,
      };
    }

    const gateInput: PreGateInput = {
      tool,
      params,
      state,
      agentContext,
      recentObservations: [...state.observations, ...newObservations],
    };
    const gateVerdict = evaluatePreGates(gateInput);
    if (!gateVerdict.ok) {
      if (gateVerdict.kind === "hard") {
        trace(tool.name, false, { reason: gateVerdict.error, via: "pre-gate" });
        error = gateVerdict.error;
        events.push({ type: "agent/error", error });
        finished = true;
        break;
      }
      if (gateVerdict.kind === "soft") {
        trace(tool.name, false, { reason: gateVerdict.error, via: "pre-gate" });
        newSummaries.push(`[${tool.name}] ${gateVerdict.error}`);
        newMessages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          name: tool.name,
          content: `Tool result (${tool.name}):\n${gateVerdict.error}`,
        });
        events.push({
          type: "agent/observation",
          tool: tool.name,
          result: { success: false, error: gateVerdict.error },
          error: gateVerdict.error,
        });
        continue;
      }
      const blocked = rejectGate(toolCall, gateVerdict.error);
      if (blocked) return blocked;
      continue;
    }

    const prereqOutcome = await runToolPrerequisites({
      tool,
      params,
      tcIdx,
      toolQueue,
      state,
      agentContext,
      tools,
      events,
      newMessages,
      newSummaries,
      newObservations,
      newTrace,
      plan,
      toolCallCount,
      steer,
      trace,
    });
    if (prereqOutcome.kind === "pause") {
      return prereqOutcome.stateUpdate;
    }
    if (prereqOutcome.kind === "skip_tool") {
      plan = prereqOutcome.plan;
      toolCallCount = prereqOutcome.toolCallCount;
      continue;
    }
    params = prereqOutcome.params;
    plan = prereqOutcome.plan;
    toolCallCount = prereqOutcome.toolCallCount;

    const phaseVerdict = evaluatePhaseGate({
      ...gateInput,
      params,
    });
    if (!phaseVerdict.ok) {
      const blocked = rejectGate(toolCall, phaseVerdict.error);
      if (blocked) return blocked;
      continue;
    }

    if (tool.name === "ingest_project_data") {
      const fileId = String(params.attachmentId ?? params.fileId ?? "").trim();
      if (fileId) {
        const gap = attachmentReadGap(
          [...state.observations, ...newObservations],
          fileId,
        );
        if (gap) {
          const blocked = rejectGate(toolCall, gap);
          if (blocked) return blocked;
          continue;
        }
      }
    }

    if (shouldRequestConfirmation(tool)) {
      events.push({ type: "agent/action", tool: tool.name, params });
    } else {
      runtime.emitLiveEvent?.({ type: "agent/action", tool: tool.name, params });
    }

    if (shouldRequestConfirmation(tool)) {
      const granted = isConfirmGranted(grantedConfirm, tool.name, params);
      if (!granted) {
        const confirmParams =
          tool.name === "import_reference"
            ? await buildImportReferenceConfirmParams(params, agentContext)
            : tool.name === "ingest_project_data"
              ? await buildIngestConfirmParams(params, agentContext)
              : params;
        const { message, preview } = buildToolConfirmMessage(tool.name, confirmParams);
        const confirmReq = {
          tool: tool.name,
          params: confirmParams,
          message,
          ...(preview ? { preview } : {}),
        };
        events.push({
          type: "agent/confirm",
          ...confirmReq,
        });
        newSummaries.push(`[${tool.name}] 等待用户确认`);
        newMessages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          name: tool.name,
          content:
            `Tool result (${tool.name}):\n需要用户在界面确认后才能执行。请等待确认，不要自行填写 userConfirmed。`,
        });
        if (plan) {
          const focus = getFocusSubtask(plan);
          plan = { ...plan, focusSubtaskId: focus?.id ?? null };
          events.push({ type: "agent/plan", plan });
        }
        return {
          pendingToolCalls: toolQueue.slice(tcIdx + 1),
          toolCallCount,
          toolSummaries: newSummaries,
          observations: newObservations,
          messages: newMessages,
          events,
          plan,
          toolTrace: newTrace,
          ...(reflectReset ? { reflectCount: 0 } : {}),
          awaitingConfirm: confirmReq,
          grantedConfirm: null,
          finished: true,
        };
      }
      params = { ...params, userConfirmed: true };
      grantedConfirm = null;
    }

    consecutiveGateRejects = 0;
    recentGateReasons.length = 0;
    agentContext.budget.toolCallCount += 1;
    toolCallCount += 1;
    agentContext.intentKind = state.intentKind ?? agentContext.intentKind;
    agentContext.goal = state.goal || agentContext.goal;

    try {
      const startedAt = Date.now();
      const result = await tool.execute(params, agentContext);
      trace(tool.name, result.success, {
        reason: result.success ? undefined : result.error,
        via: result.success ? "ok" : "fail",
        ms: Date.now() - startedAt,
      });
      const line = result.success
        ? `[${tool.name}] ${result.summary ?? "完成"}`
        : `[${tool.name}] 失败: ${result.error ?? "未知错误"}`;
      newSummaries.push(line);
      newMessages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        name: tool.name,
        content: formatToolObservationForLlm(tool.name, result),
      });
      events.push({
        type: "agent/observation",
        tool: tool.name,
        result,
        error: result.success ? undefined : result.error,
      });
      newObservations.push({
        tool: tool.name,
        success: result.success,
        error: result.error,
        data: result.data,
      });
      if (result.success && tool.name === "write_section") reflectReset = true;
      plan = advancePlanAfterTool(plan, tool.name, result.success);
      if (result.success && isProjectMutatingTool(tool.name)) {
        markAgentProjectDirty(agentContext);
        await refreshAgentProjectContext(agentContext);
      }

      const postHookOutcome = await runToolPostHooks({
        tool,
        toolCall,
        result,
        tcIdx,
        toolQueue,
        state,
        agentContext,
        events,
        newMessages,
        newSummaries,
        newObservations,
        newTrace,
        plan,
        toolCallCount,
        reflectReset,
        turnSignals,
        setTurnSignals,
        steer,
        trace,
      });
      if (postHookOutcome.kind === "return_state") {
        return postHookOutcome.stateUpdate;
      }

      const postVerdict = evaluatePostGates({
        tool,
        result,
        state,
        agentContext,
      });
      if (!postVerdict.ok && postVerdict.kind === "checkpoint") {
        const checkpoint = postVerdict.checkpoint;
        events.push({ type: "agent/checkpoint", checkpoint });
        events.push({ type: "agent/status", status: "awaiting_checkpoint" });
        if (postVerdict.updateFocus && plan) {
          const focus = getFocusSubtask(plan);
          plan = { ...plan, focusSubtaskId: focus?.id ?? null };
          events.push({ type: "agent/plan", plan });
        }
        return {
          pendingToolCalls: toolQueue.slice(tcIdx + 1),
          toolCallCount,
          toolSummaries: newSummaries,
          observations: newObservations,
          messages: newMessages,
          events,
          plan,
          toolTrace: newTrace,
          ...(reflectReset ? { reflectCount: 0 } : {}),
          awaitingCheckpoint: checkpoint,
          finished: true,
          ...(checkpoint.kind === "outline_approve" || checkpoint.kind === "blueprint_approve"
            ? {
                approvedCheckpointKinds: revokeApprovedKind(
                  state.approvedCheckpointKinds ?? [],
                  checkpoint.kind,
                ),
              }
            : {}),
        };
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      trace(tool.name, false, { reason: errMsg, via: "throw" });
      newSummaries.push(`[${tool.name}] 失败: ${errMsg}`);
      newMessages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        name: tool.name,
        content: `Tool result (${tool.name}):\n${errMsg}`,
      });
      events.push({ type: "agent/observation", tool: tool.name, error: errMsg });
      newObservations.push({ tool: tool.name, success: false, error: errMsg });
      plan = advancePlanAfterTool(plan, tool.name, false);
    }
  }

  if (plan) {
    const focus = getFocusSubtask(plan);
    plan = { ...plan, focusSubtaskId: focus?.id ?? null };
    events.push({ type: "agent/plan", plan });
  }

  return {
    pendingToolCalls: [],
    toolCallCount,
    toolSummaries: newSummaries,
    observations: newObservations,
    messages: newMessages,
    events,
    error,
    toolTrace: newTrace,
    ...(reflectReset ? { reflectCount: 0 } : {}),
    finished: finished || undefined,
    plan,
    grantedConfirm,
    turnSignals,
  };
}

/** 反思节点：写完章节未自查时轻推验证/修正，再回 agent；否则放行收尾 */
export async function reflectNode(
  state: AgentGraphStateType,
  config: LangGraphRunnableConfig,
): Promise<Partial<AgentGraphStateType>> {
  const { agentContext } = getAgentGraphRuntime(config.configurable);
  const events: AgentSSEEvent[] = [];

  if (agentContext.signal.aborted) {
    return {
      finished: true,
      events: [{ type: "agent/status", status: "cancelled" }],
    };
  }

  const thisRun = observationsThisRun(state.observations, state.intentObsOffset);
  const analysis = analyzeReflection(thisRun);
  if (!analysis.nudge || state.reflectCount >= MAX_REFLECT_ROUNDS) {
    return { finished: true, events };
  }

  events.push({ type: "agent/status", status: "thinking" });
  const msgs: AgentGraphStateType["messages"] = [];
  const nextSignals = applySteer(
    Boolean(agentContext.phaseCardEnabled),
    state.turnSignals ?? agentContext.turnSignals ?? [],
    msgs,
    "reflect",
    analysis.nudge,
  );
  agentContext.turnSignals = nextSignals;
  return {
    finished: false,
    reflectCount: state.reflectCount + 1,
    messages: msgs,
    turnSignals: nextSignals,
    events,
  };
}

export async function finalizeNode(
  state: AgentGraphStateType,
): Promise<Partial<AgentGraphStateType>> {
  if (state.events.some((e) => e.type === "agent/status" && e.status === "cancelled")) {
    return { finished: true };
  }

  if (state.error && state.events.some((e) => e.type === "agent/error")) {
    return { finished: true };
  }

  if (state.awaitingConfirm) {
    return {
      finished: true,
      events: [
        { type: "agent/status", status: "awaiting_checkpoint" },
      ],
    };
  }

  if (state.awaitingCheckpoint) {
    const cp = state.awaitingCheckpoint;
    return {
      finished: true,
      events: [
        {
          type: "agent/thought",
          content: `已暂停：${cp.title}。请在面板中批准或提出修改意见后继续。`,
        },
        { type: "agent/status", status: "awaiting_checkpoint" },
      ],
    };
  }

  const thisRun = observationsThisRun(state.observations, state.intentObsOffset);
  const announced = thoughtAnnouncesUnfinishedTool(
    state.finalThought,
    thisRun,
  );
  const turnSummaryCount = Math.max(0, state.toolCallCount);
  const turnSummaries =
    turnSummaryCount > 0
      ? state.toolSummaries.slice(-turnSummaryCount)
      : [];
  const parts = [
    state.finalThought?.trim(),
    turnSummaries.length > 0
      ? `执行摘要:\n${turnSummaries.join("\n")}`
      : null,
    announced
      ? `——\n刚才只是口头说了要「${announced.label}」，还没有真正执行。请直接说「继续」或点下方快捷按钮。`
      : null,
  ].filter(Boolean);

  const events: AgentSSEEvent[] = [
    { type: "agent/status", status: "finalizing" },
    {
      type: "agent/complete",
      summary: {
        text: parts.join("\n\n") || "任务已完成。",
        toolCallCount: turnSummaries.length,
        keyFindings: [],
      },
    },
    { type: "agent/status", status: "completed" },
  ];

  return { events, finished: true };
}
