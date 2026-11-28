/**
 * 确认批准执行器（ORCH-CONV-04）：
 * 从 run-graph.ts 抽离 confirmDecision.approved 的工具执行、实时队列竞态排空、快照刷新与观察拼装，
 * 并补齐确认路径的 toolTrace 记录（与 toolsNode 同源）。
 */
import type {
  AgentConfirmRequest,
  AgentRequest,
  AgentSSEEvent,
  AgentToolResult,
} from "@/contracts/agent";
import type { AgentUiMessage } from "@/contracts/agent-session";
import type { AgentGraphStateType } from "@/lib/agent/langgraph/state";
import { advancePlanAfterTool } from "@/lib/agent/core/plan-progress";
import { formatToolObservationForLlm } from "@/lib/agent/session/observation-memory";
import { isProjectMutatingTool } from "@/lib/agent/project-mutated";
import {
  markAgentProjectDirty,
  refreshAgentProjectContext,
} from "@/lib/agent/project-refresh";
import { makeToolTrace } from "@/lib/agent/session/tool-trace";
import type { AgentContext, ToolDefinition } from "@/lib/agent/types";
import { appendUiFromAgentEvent } from "@/lib/agent/ui-transcript";

export interface ConfirmLiveQueue {
  next(): Promise<IteratorResult<AgentSSEEvent>>;
  clear(): void;
}

export interface RunApprovedConfirmInput {
  confirmDecision: NonNullable<AgentRequest["confirmDecision"]>;
  pendingConfirmFromDb: AgentConfirmRequest | null;
  sessionId?: string;
  tools: ToolDefinition[];
  context: AgentContext;
  liveQueue: ConfirmLiveQueue;
  initialState: Partial<AgentGraphStateType>;
  uiTranscript: AgentUiMessage[];
}

export type RunApprovedConfirmResult =
  | {
      ok: true;
      initialState: Partial<AgentGraphStateType>;
      uiTranscript: AgentUiMessage[];
    }
  | {
      ok: false;
    };

export async function* runApprovedConfirmTool(
  input: RunApprovedConfirmInput,
): AsyncGenerator<AgentSSEEvent, RunApprovedConfirmResult> {
  const {
    confirmDecision,
    pendingConfirmFromDb,
    sessionId,
    tools,
    context,
    liveQueue,
  } = input;
  let { initialState, uiTranscript } = input;

  const pendingConfirm =
    pendingConfirmFromDb && pendingConfirmFromDb.tool === confirmDecision.tool
      ? pendingConfirmFromDb
      : confirmDecision.tool
          && confirmDecision.params
          && typeof confirmDecision.params === "object"
        ? {
            tool: confirmDecision.tool,
            params: confirmDecision.params as Record<string, unknown>,
            message: `确认执行：${confirmDecision.tool}`,
          }
        : null;

  if (!pendingConfirm || pendingConfirm.tool !== confirmDecision.tool) {
    yield {
      type: "agent/error",
      error: "没有待确认的操作或已过期，请重新发起检索后再导入",
    };
    if (sessionId) {
      yield {
        type: "agent/session",
        sessionId,
        status: "error",
      };
    }
    return { ok: false };
  }

  const tool = tools.find((t) => t.name === pendingConfirm.tool);
  if (!tool) {
    yield {
      type: "agent/error",
      error: `未知工具: ${pendingConfirm.tool}`,
    };
    return { ok: false };
  }

  const trustedParams = {
    ...pendingConfirm.params,
    userConfirmed: true,
    ...(Array.isArray(confirmDecision.selectedIndices)
      && confirmDecision.selectedIndices.length > 0
      ? { selectedIndices: confirmDecision.selectedIndices }
      : {}),
  };
  const displayParams: Record<string, unknown> = Object.fromEntries(
    Object.entries(trustedParams).filter(
      ([k]) => k !== "importItems" && k !== "dataItems",
    ),
  );

  yield { type: "agent/status", status: "executing" };
  const actionEvent: AgentSSEEvent = {
    type: "agent/action",
    tool: tool.name,
    params: displayParams,
  };
  yield actionEvent;
  uiTranscript = appendUiFromAgentEvent(uiTranscript, actionEvent);

  const startedAt = Date.now();
  const executeTask = tool.execute(trustedParams, context);
  const executePromise = Promise.resolve(executeTask).then(
    (r) => ({ kind: "result" as const, result: r }),
    (err: unknown) => ({
      kind: "result" as const,
      result: {
        success: false as const,
        error: err instanceof Error ? err.message : String(err),
      },
    }),
  );

  let result: AgentToolResult;
  for (;;) {
    const liveNext = liveQueue
      .next()
      .then((v) => ({ kind: "live" as const, value: v }));
    const raced = await Promise.race([executePromise, liveNext]);
    if (raced.kind === "result") {
      result = raced.result;
      liveQueue.clear();
      break;
    }
    if (!raced.value.done) {
      yield raced.value.value;
    }
  }
  const elapsedMs = Date.now() - startedAt;

  const obsEvent: AgentSSEEvent = {
    type: "agent/observation",
    tool: tool.name,
    result,
    error: result.success ? undefined : result.error,
  };
  yield obsEvent;
  uiTranscript = appendUiFromAgentEvent(uiTranscript, obsEvent);

  context.budget.toolCallCount += 1;
  const line = result.success
    ? `[${tool.name}] ${result.summary ?? "完成"}`
    : `[${tool.name}] 失败: ${result.error ?? "未知错误"}`;

  if (result.success && context.projectId && isProjectMutatingTool(tool.name)) {
    try {
      markAgentProjectDirty(context);
      await refreshAgentProjectContext(context, { withMemory: false });
    } catch {
      /* ignore */
    }
  }

  const nextPlan = advancePlanAfterTool(
    initialState.plan,
    tool.name,
    result.success,
  );
  if (nextPlan) {
    yield { type: "agent/plan", plan: nextPlan };
  }

  const traceEntry = makeToolTrace({
    tool: tool.name,
    ok: result.success,
    intentKind: initialState.intentKind ?? context.intentKind ?? null,
    reason: result.success ? undefined : result.error,
    via: result.success ? "ok" : "fail",
    ms: elapsedMs,
  });

  initialState = {
    ...initialState,
    awaitingConfirm: null,
    grantedConfirm: null,
    plan: nextPlan,
    toolCallCount: (initialState.toolCallCount ?? 0) + 1,
    toolSummaries: [...(initialState.toolSummaries ?? []), line],
    toolTrace: [...(initialState.toolTrace ?? []), traceEntry],
    observations: [
      ...(initialState.observations ?? []),
      {
        tool: tool.name,
        success: result.success,
        error: result.error,
        data: result.data,
      },
    ],
    messages: [
      ...(initialState.messages ?? []),
      {
        role: "user",
        content:
          `【确认】用户已批准。服务端已执行 ${tool.name}：\n`
          + formatToolObservationForLlm(tool.name, result)
          + `\n请用中文向用户说明结果，不要再次调用同一导入。`,
      },
    ],
  };

  return { ok: true, initialState, uiTranscript };
}
