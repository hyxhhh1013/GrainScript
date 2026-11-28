/**
 * 只读工具并行快路径。
 *
 * 背景：toolsNode 原实现串行 await 每个工具调用；文献检索/多读路径（连读多篇、
 * 多轮换 query 搜索、读章节+列表）大量互相独立的只读调用被白白排队。
 *
 * 策略：
 * - 仅当 pendingToolCalls 全部命中 PARALLEL_READ_TOOLS 白名单（纯读、无确认、
 *   无 checkpoint 副作用）时才走快路径；混入写/确认/检查点工具时由 toolsNode
 *   原串行循环处理，快路径对其零影响。
 * - 门禁与串行路径同源：evaluatePreGates + evaluatePhaseGate（含摘要/审查/分类意图），
 *   门禁用「增量累计观察」模拟串行路径（接纳批次时按 success:true 合成观察）；
 *   执行用 Promise.all；结果按原顺序产出，保证 SSE 事件与 observations 顺序稳定。
 * - agent/action→agent/observation 按批次成组发出（A,A,O,O）而非逐个交织；未知工具分支
 *   在图中不可达（allParallelSafe 不通过时由 toolsNode 串行处理）。
 * - 停滞熔断（noteToolProgress 的 stagnant）对并行批不生效：批内调用已全部执行，
 *   无法事后熔断；全只读批的合法读取应被放行，串行路径的熔断仍对混入写入的批次生效。
 */

import type { AgentSSEEvent } from "@/contracts/agent";
import { findTool, parseToolArgs } from "@/lib/agent/core/tool-registry";
import { advancePlanAfterTool } from "@/lib/agent/core/plan-progress";
import { formatToolObservationForLlm } from "@/lib/agent/session/observation-memory";
import type { AgentGraphStateType } from "@/lib/agent/langgraph/state";
import type { AgentToolTrace } from "@/contracts/agent-session";
import { makeToolTrace, type AgentToolTraceVia } from "@/lib/agent/session/tool-trace";
import type { AgentGraphRuntime } from "@/lib/agent/langgraph/runtime";
import { applySteer } from "@/lib/agent/core/phase-card";
import {
  evaluatePhaseGate,
  evaluatePreGates,
  type PreGateInput,
} from "@/lib/agent/langgraph/tool-gates";
import type {
  LLMMessage,
  ParsedToolCall,
  ToolDefinition,
  ToolObservation,
} from "@/lib/agent/types";
import {
  buildFigureQaContinueNudge,
  collectFigureQaFailures,
  countFigureQaFailsThisRun,
  latestFigurePlotHref,
} from "@/lib/agent/figures/figure-loop";
import { buildClarifyCheckpoint } from "@/lib/agent/core/checkpoints";
import { decideAfterWall } from "@/lib/agent/core/wall-policy";

import { DERIVED_PARALLEL_READ_TOOLS } from "@/lib/agent/core/tool-meta";

/** 纯读、无确认、无 checkpoint/记忆副作用、可乱序并行的工具白名单（派生自 core/tool-meta.ts） */
export const PARALLEL_READ_TOOLS: ReadonlySet<string> = DERIVED_PARALLEL_READ_TOOLS;

/** 全部调用都可安全并行时才走快路径 */
export function allParallelSafe(
  pending: ParsedToolCall[],
  tools: ToolDefinition[],
): boolean {
  if (pending.length < 2) return false;
  return pending.every((tc) => {
    const tool = findTool(tools, tc.name);
    return (
      tool !== undefined
      && PARALLEL_READ_TOOLS.has(tool.name)
      && !tool.requiresConfirmation
    );
  });
}

/** 并行执行全部只读调用，返回与串行路径同构的 state 更新 */
export async function runParallelReads(
  state: AgentGraphStateType,
  runtime: AgentGraphRuntime,
): Promise<Partial<AgentGraphStateType>> {
  const { agentContext, tools } = runtime;
  let turnSignals = state.turnSignals ?? agentContext.turnSignals ?? [];
  const events: AgentSSEEvent[] = [{ type: "agent/status", status: "executing" }];
  const newMessages: LLMMessage[] = [];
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
  let toolCallCount = state.toolCallCount;
  let error: string | null = null;
  let plan = state.plan;

  const rejectGate = (
    toolCall: Pick<ParsedToolCall, "id" | "name">,
    err: string,
  ) => {
    const toolName = toolCall.name;
    trace(toolName, false, { reason: err, via: "pre-gate" });
    newSummaries.push(`[${toolName}] 失败: ${err}`);
    newMessages.push({
      role: "tool",
      tool_call_id: toolCall.id,
      name: toolName,
      content: `Tool result (${toolName}):\n${err}`,
    });
    events.push({
      type: "agent/observation",
      tool: toolName,
      result: { success: false, error: err },
      error: err,
    });
    plan = advancePlanAfterTool(plan, toolName, false);
  };

  // 门禁基于「增量累计观察」判定：随批次接纳逐步 push 合成观察，模拟串行路径。
  // 串行在评估 list_references 前已记录 inspect_project 的 observation；并行无法预知
  // 执行结果，故接纳时按 success:true 推进——对诊断 inspect 门禁/引用读上限等只读相关门禁等价。
  const effectiveObs = [...state.observations];
  const batch: Array<{
    toolCall: ParsedToolCall;
    tool: ToolDefinition;
    params: Record<string, unknown>;
  }> = [];

  for (const toolCall of state.pendingToolCalls) {
    if (
      agentContext.budget.toolCallCount + batch.length
      >= agentContext.budget.maxToolCalls
    ) {
      error = `单次任务最多调用 ${agentContext.budget.maxToolCalls} 次工具`;
      events.push({ type: "agent/error", error });
      trace(toolCall.name, false, { reason: error, via: "budget" });
      break;
    }

    const tool = findTool(tools, toolCall.name);
    if (!tool) {
      rejectGate(toolCall, `未知工具: ${toolCall.name}`);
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
    const params = parseToolArgs(toolCall.args);

    const gateInput: PreGateInput = {
      tool,
      params,
      state,
      agentContext,
      recentObservations: effectiveObs,
    };
    const gateVerdict = evaluatePreGates(gateInput);
    if (!gateVerdict.ok) {
      if (gateVerdict.kind === "hard") {
        trace(tool.name, false, { reason: gateVerdict.error, via: "pre-gate" });
        error = gateVerdict.error;
        events.push({ type: "agent/error", error });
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
      rejectGate(toolCall, gateVerdict.error);
      continue;
    }

    const phaseVerdict = evaluatePhaseGate(gateInput);
    if (!phaseVerdict.ok) {
      rejectGate(toolCall, phaseVerdict.error);
      continue;
    }

    // 通过全部门禁：与串行路径一致，优先走实时通道即时推 action（前端立即显示工具卡），无 live 通道时回落 events
    const actionEvent: AgentSSEEvent = { type: "agent/action", tool: tool.name, params };
    if (runtime.emitLiveEvent) {
      runtime.emitLiveEvent(actionEvent);
    } else {
      events.push(actionEvent);
    }
    batch.push({ toolCall, tool, params });
    // 合成观察：让后续调用的门禁看到「本工具已在批内执行」（串行等价）
    effectiveObs.push({ tool: tool.name, success: true, data: undefined });
  }

  // 并行执行：只读互不依赖；单点失败捕获为 success:false，不中断其它调用
  const results = await Promise.all(
    batch.map(async ({ toolCall, tool, params }) => {
      agentContext.budget.toolCallCount += 1;
      const startedAt = Date.now();
      try {
        const result = await tool.execute(params, agentContext);
        return { toolCall, tool, params, result, ms: Date.now() - startedAt };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          toolCall,
          tool,
          params,
          result: { success: false as const, error: msg },
          ms: Date.now() - startedAt,
          thrown: true,
        };
      }
    }),
  );

  // 按原顺序记录结果
  for (const item of results) {
    const { toolCall, tool, result, ms } = item;
    toolCallCount += 1;
    trace(tool.name, result.success, {
      reason: result.success ? undefined : result.error,
      via: "thrown" in item && item.thrown ? "throw" : result.success ? "ok" : "fail",
      ms,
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
      data: "data" in result ? result.data : undefined,
    });
    plan = advancePlanAfterTool(plan, tool.name, result.success);
  }

  // 并行 read_figure(qa) 未走串行 figure-loop：在此补硬 nudge，避免模型空口收尾
  const qaFails = collectFigureQaFailures(newObservations);
  if (qaFails.length > 0) {
    const allObs = [...state.observations, ...newObservations];
    const wall = decideAfterWall({
      kind: "figure_qa",
      hits: countFigureQaFailsThisRun(allObs, state.intentObsOffset),
      plotHref: latestFigurePlotHref(allObs) ?? undefined,
    });
    if (wall.kind === "ask") {
      trace("figure_qa_wall", false, { reason: wall.reason, via: "post-gate" });
      newSummaries.push(`[figure-loop] ${wall.reason}，等用户选择`);
      const checkpoint = buildClarifyCheckpoint(wall.question);
      events.push({ type: "agent/checkpoint", checkpoint });
      events.push({ type: "agent/status", status: "awaiting_checkpoint" });
      if (plan) events.push({ type: "agent/plan", plan });
      return {
        pendingToolCalls: [],
        toolCallCount,
        toolSummaries: newSummaries,
        observations: newObservations,
        messages: newMessages,
        events,
        error,
        toolTrace: newTrace,
        plan,
        awaitingCheckpoint: checkpoint,
        finished: true,
      };
    }
  }
  for (const imageUrl of qaFails) {
    newSummaries.push(`[figure-loop] QA 未通过：下一轮必须 replaceImageUrl=${imageUrl}`);
    turnSignals = applySteer(
      Boolean(runtime.agentContext.phaseCardEnabled),
      turnSignals,
      newMessages,
      "figure_continue",
      buildFigureQaContinueNudge(imageUrl),
    );
    runtime.agentContext.turnSignals = turnSignals;
  }

  if (plan) {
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
    ...(error ? { finished: true } : {}),
    plan,
    turnSignals,
  };
}
