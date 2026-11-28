/**
 * 工具前置补齐编排器（ORCH-CONV-03a）：
 * 从 toolsNode 抽离 generate_outline 题目确认与写节工具（write_section 等）的大纲/蓝图自动补齐循环。
 */
import type {
  AgentCheckpointRequest,
  AgentPlan,
  AgentSSEEvent,
} from "@/contracts/agent";
import type { AgentToolTrace } from "@/contracts/agent-session";
import { blueprintPreviewFromToolData } from "@/lib/agent/hitl/blueprint-review";
import {
  buildBlueprintCheckpoint,
  buildClarifyCheckpoint,
  buildConfigCheckpoint,
  buildOutlineCheckpoint,
  paperConfigSettled,
  revokeApprovedKind,
  shouldPauseForBlueprintApprove,
  shouldPauseForOutlineApprove,
} from "@/lib/agent/core/checkpoints";
import {
  ensureNextWritePrerequisite,
  isWriteToolNeedingPrereqs,
  listMissingWritePrereqs,
  type WritePrereqStep,
} from "@/lib/agent/core/ensure-write-prereqs";
import {
  OUTLINE_PREREQ_HOLD_MESSAGE,
  OUTLINE_PREREQ_QUESTION,
  readOutlinePrereqConsent,
} from "@/lib/agent/core/outline-prereq-consent";
import { advancePlanAfterTool } from "@/lib/agent/core/plan-progress";
import {
  TITLE_PREREQ_HOLD_MESSAGE,
  readTitlePrereqConsent,
  shouldAskTitleBeforeOutline,
  titlePrereqQuestion,
} from "@/lib/agent/core/title-prereq-consent";
import type { AgentGraphStateType } from "@/lib/agent/langgraph/state";
import { formatToolObservationForLlm } from "@/lib/agent/session/observation-memory";
import { outlineTextFromToolData } from "@/lib/agent/hitl/outline-review";
import {
  markAgentProjectDirty,
  refreshAgentProjectContext,
} from "@/lib/agent/project-refresh";
import type { AgentToolTraceVia } from "@/lib/agent/session/tool-trace";
import type {
  AgentContext,
  LLMMessage,
  ParsedToolCall,
  ToolDefinition,
  ToolObservation,
} from "@/lib/agent/types";

/**
 * 自动补齐的前置 step 是否命中批准检查点（大纲/蓝图写回后一律暂停）。
 * 返回检查点请求；未命中返回 null。大纲全文优先 data.outline。
 */
export function buildPrereqCheckpoint(
  state: AgentGraphStateType,
  step: {
    tool: WritePrereqStep;
    result: { success: boolean; data?: unknown; summary?: string; error?: string };
  },
): AgentCheckpointRequest | null {
  if (!step.result.success) return null;
  const approvedKinds = state.approvedCheckpointKinds ?? [];
  const preview =
    step.tool === "generate_writing_blueprint"
      ? blueprintPreviewFromToolData(step.result.data, step.result.summary ?? "")
      : outlineTextFromToolData(step.result.data, step.result.summary ?? "");
  if (
    step.tool === "generate_outline"
    && shouldPauseForOutlineApprove({
      goal: state.goal,
      toolName: "generate_outline",
      toolSuccess: true,
      persisted: true,
      approvedKinds,
    })
  ) {
    return buildOutlineCheckpoint(preview);
  }
  if (
    step.tool === "generate_writing_blueprint"
    && shouldPauseForBlueprintApprove({
      goal: state.goal,
      toolName: step.tool,
      toolSuccess: true,
      persisted: true,
      approvedKinds,
    })
  ) {
    return buildBlueprintCheckpoint(preview);
  }
  return null;
}

export interface ToolPrereqContext {
  tool: ToolDefinition;
  params: Record<string, unknown>;
  tcIdx: number;
  toolQueue: ParsedToolCall[];
  state: AgentGraphStateType;
  agentContext: AgentContext;
  tools: ToolDefinition[];
  events: AgentSSEEvent[];
  newMessages: LLMMessage[];
  newSummaries: string[];
  newObservations: ToolObservation[];
  newTrace: AgentToolTrace[];
  plan: AgentPlan | null;
  toolCallCount: number;
  steer: (code: string, text: string) => void;
  trace: (
    toolName: string,
    ok: boolean,
    extra?: { reason?: string | null; via?: AgentToolTraceVia; ms?: number },
  ) => void;
}

export type ToolPrereqOutcome =
  | {
      kind: "continue";
      params: Record<string, unknown>;
      plan: AgentPlan | null;
      toolCallCount: number;
    }
  | {
      kind: "skip_tool";
      plan: AgentPlan | null;
      toolCallCount: number;
    }
  | {
      kind: "pause";
      stateUpdate: Partial<AgentGraphStateType>;
    };

export async function runToolPrerequisites(
  ctx: ToolPrereqContext,
): Promise<ToolPrereqOutcome> {
  const {
    tool,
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
    steer,
    trace,
  } = ctx;
  let { params, plan, toolCallCount } = ctx;

  const configBlocksStructure =
    Boolean(agentContext.projectSnapshot)
    && !paperConfigSettled({
      hasPaperConfig: Boolean(agentContext.projectSnapshot?.hasPaperConfig),
      approvedKinds: state.approvedCheckpointKinds ?? [],
    });

  const pauseForPaperConfig = (): ToolPrereqOutcome => {
    const checkpoint = buildConfigCheckpoint();
    events.push({ type: "agent/checkpoint", checkpoint });
    events.push({ type: "agent/status", status: "awaiting_checkpoint" });
    return {
      kind: "pause",
      stateUpdate: {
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
      },
    };
  };

  const pauseWithClarify = (question: string): ToolPrereqOutcome => {
    const checkpoint = buildClarifyCheckpoint(question);
    events.push({ type: "agent/checkpoint", checkpoint });
    events.push({ type: "agent/status", status: "awaiting_checkpoint" });
    return {
      kind: "pause",
      stateUpdate: {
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
      },
    };
  };

  const pauseWithHold = (holdMessage: string): ToolPrereqOutcome => {
    newSummaries.push(`[${tool.name}] ${holdMessage}`);
    newMessages.push({ role: "user", content: holdMessage });
    events.push({
      type: "agent/observation",
      tool: tool.name,
      result: { success: false, error: holdMessage },
      error: holdMessage,
    });
    trace(tool.name, false, { reason: holdMessage, via: "pre-gate" });
    return {
      kind: "pause",
      stateUpdate: {
        pendingToolCalls: [],
        toolCallCount,
        toolSummaries: newSummaries,
        observations: newObservations,
        messages: newMessages,
        events,
        plan,
        toolTrace: newTrace,
        finalThought: holdMessage,
        finished: true,
      },
    };
  };

  if (tool.name === "generate_outline") {
    const currentTitle = agentContext.projectSnapshot?.title ?? "";
    const recentObs = [...state.observations, ...newObservations];
    if (
      shouldAskTitleBeforeOutline({
        goal: state.goal,
        intentKind: state.intentKind,
        title: currentTitle,
        observations: recentObs,
      })
    ) {
      const consent = readTitlePrereqConsent(state.messages, currentTitle);
      if (consent.kind === "unset") {
        return pauseWithClarify(titlePrereqQuestion(currentTitle));
      }
      if (consent.kind === "hold") {
        return pauseWithHold(TITLE_PREREQ_HOLD_MESSAGE);
      }
      if (consent.kind === "title") {
        params = { ...params, confirmedTitle: consent.title };
      }
    }
  }

  // 写节前补大纲/蓝图。缺大纲先问用户；生成后大纲和蓝图都暂停等人批准。
  if (isWriteToolNeedingPrereqs(tool.name)) {
    const prereqRan: string[] = [];
    let prereqErr: string | null = null;

    for (;;) {
      const missing = listMissingWritePrereqs(agentContext.projectSnapshot);
      if (
        configBlocksStructure
        && (missing[0] === "generate_outline" || missing[0] === "generate_writing_blueprint")
      ) {
        return pauseForPaperConfig();
      }
      let outlineExtra: Record<string, unknown> | undefined;
      if (missing[0] === "generate_outline") {
        const currentTitle = agentContext.projectSnapshot?.title ?? "";
        const recentObs = [...state.observations, ...newObservations];
        if (
          shouldAskTitleBeforeOutline({
            goal: state.goal,
            intentKind: state.intentKind,
            title: currentTitle,
            observations: recentObs,
          })
        ) {
          const titleConsent = readTitlePrereqConsent(state.messages, currentTitle);
          if (titleConsent.kind === "unset") {
            return pauseWithClarify(titlePrereqQuestion(currentTitle));
          }
          if (titleConsent.kind === "hold") {
            return pauseWithHold(TITLE_PREREQ_HOLD_MESSAGE);
          }
          if (titleConsent.kind === "title") {
            outlineExtra = { ...(outlineExtra ?? {}), confirmedTitle: titleConsent.title };
          }
        }
        const consent = readOutlinePrereqConsent(state.messages);
        if (consent.kind === "unset") {
          return pauseWithClarify(OUTLINE_PREREQ_QUESTION);
        }
        if (consent.kind === "hold") {
          return pauseWithHold(OUTLINE_PREREQ_HOLD_MESSAGE);
        }
        if (consent.kind === "skeleton") {
          outlineExtra = { ...(outlineExtra ?? {}), userSkeleton: consent.skeleton };
        }
      }

      const ensured = await ensureNextWritePrerequisite(
        agentContext,
        tools,
        () => {
          markAgentProjectDirty(agentContext);
          return refreshAgentProjectContext(agentContext);
        },
        outlineExtra,
      );
      toolCallCount = agentContext.budget.toolCallCount;

      for (const step of ensured.steps) {
        if (!agentContext.emitLiveEvent) {
          events.push({
            type: "agent/action",
            tool: step.tool,
            params: { persistToProject: true, autoPrereq: true },
          });
        }
        trace(step.tool, step.result.success, {
          reason: step.result.success ? undefined : step.result.error,
          via: step.result.success ? "ok" : "fail",
        });
        const stepLine = step.result.success
          ? `[${step.tool}] ${step.result.summary ?? "自动补齐完成"}`
          : `[${step.tool}] 失败: ${step.result.error ?? "未知错误"}`;
        newSummaries.push(stepLine);
        newMessages.push({
          role: "user",
          content: formatToolObservationForLlm(step.tool, step.result),
        });
        events.push({
          type: "agent/observation",
          tool: step.tool,
          result: step.result,
          error: step.result.success ? undefined : step.result.error,
        });
        newObservations.push({
          tool: step.tool,
          success: step.result.success,
          error: step.result.error,
          data: step.result.data,
        });
        plan = advancePlanAfterTool(plan, step.tool, step.result.success);
        if (step.result.success) prereqRan.push(step.tool);

        const cp = buildPrereqCheckpoint(state, step);
        if (cp) {
          events.push({ type: "agent/checkpoint", checkpoint: cp });
          events.push({ type: "agent/status", status: "awaiting_checkpoint" });
          return {
            kind: "pause",
            stateUpdate: {
              // 自动补齐生成了新大纲/蓝图后，原写节调用是在无大纲/无蓝图时排队的，
              // 批准后必须回到 LLM 重新基于新大纲/蓝图决策，不能直接用旧参数短路执行 write_section。
              pendingToolCalls: toolQueue.slice(tcIdx + 1),
              toolCallCount,
              toolSummaries: newSummaries,
              observations: newObservations,
              messages: newMessages,
              events,
              plan,
              toolTrace: newTrace,
              awaitingCheckpoint: cp,
              finished: true,
              ...(cp.kind === "outline_approve" || cp.kind === "blueprint_approve"
                ? {
                    approvedCheckpointKinds: revokeApprovedKind(
                      state.approvedCheckpointKinds ?? [],
                      cp.kind,
                    ),
                  }
                : {}),
            },
          };
        }
      }

      if (!ensured.ok) {
        prereqErr = ensured.error ?? "自动补齐写作前置失败，请先生成大纲与蓝图";
        break;
      }
      if (ensured.ran.length === 0) break;
    }

    if (prereqErr) {
      newSummaries.push(`[${tool.name}] 失败: ${prereqErr}`);
      newMessages.push({
        role: "user",
        content: `Tool result (${tool.name}):\n${prereqErr}`,
      });
      events.push({
        type: "agent/observation",
        tool: tool.name,
        result: { success: false, error: prereqErr },
        error: prereqErr,
      });
      plan = advancePlanAfterTool(plan, tool.name, false);
      return { kind: "skip_tool", plan, toolCallCount };
    }
    if (prereqRan.length > 0) {
      steer(
        "write_prereq",
        `【系统】已自动补齐写作前置（${prereqRan.join(" → ")}），继续执行 ${tool.name}。`,
      );
    }
  }

  if (
    configBlocksStructure
    && (tool.name === "generate_outline" || tool.name === "generate_writing_blueprint")
  ) {
    return pauseForPaperConfig();
  }

  return { kind: "continue", params, plan, toolCallCount };
}
