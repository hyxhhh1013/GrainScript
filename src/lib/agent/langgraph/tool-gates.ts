/**
 * toolsNode 门禁中间件：把散落在 nodes.ts 里的工具调用前后检查抽成可组合、可单测的门禁链。
 *
 * 三组求值点：
 * - evaluatePreGates   前置：叠图替换、蓝图修订期间禁写、未绑定主张禁检索
 * - evaluatePhaseGate  阶段前提（配置 / 大纲 / 蓝图 / 结果章证据声明）——在写前置自动补齐之后
 * - evaluatePostGates  后置：clarify / 大纲批准 / 蓝图批准。空转不再停轮
 *
 * 门禁是纯决策函数：只返回裁决，副作用（推 SSE / 记摘要 / 终止循环）由 toolsNode 编排层处理。
 */
import type { AgentCheckpointKind, AgentCheckpointRequest, AgentToolResult } from "@/contracts/agent";
import type { AgentContext, ToolDefinition, ToolObservation } from "@/lib/agent/types";
import { checkAgentToolPhaseGate } from "@/lib/agent/core/phase-gates";
import {
  checkBlueprintReviseGate,
  checkDraftSearchGate,
} from "@/lib/agent/core/goal-intents";
import {
  buildBlueprintCheckpoint,
  buildClarifyCheckpoint,
  buildConfigCheckpoint,
  buildOutlineCheckpoint,
  paperConfigSettled,
  shouldPauseForBlueprintApprove,
  shouldPauseForOutlineApprove,
} from "@/lib/agent/core/checkpoints";
import { blueprintPreviewFromToolData } from "@/lib/agent/hitl/blueprint-review";
import { outlineTextFromToolData } from "@/lib/agent/hitl/outline-review";
import { checkFigureReplaceRequired } from "@/lib/agent/figures/figure-loop";
import type { AgentGraphStateType } from "./state";

/** 前置门禁输入 */
export interface PreGateInput {
  tool: ToolDefinition;
  params: Record<string, unknown>;
  state: AgentGraphStateType;
  agentContext: AgentContext;
  /** 本会话观察（含本轮已产生），供意图/叠图门禁用 */
  recentObservations: readonly ToolObservation[];
}

/**
 * 前置门禁裁决：
 * - soft     → 记 observation + 继续下一个工具（软提示）
 * - reject   → 记失败 + 标记计划 + 继续下一个工具（硬门禁但非致命）
 * - hard     → agent/error + 终止本轮（致命）
 */
export type GateVerdict =
  | { ok: true }
  | { ok: false; kind: "soft" | "reject" | "hard"; error: string };

export type PreToolGate = (input: PreGateInput) => GateVerdict;

/** 质检失败后必须带 replaceImageUrl 再出图（防叠图盲画） */
export const figureReplaceGate: PreToolGate = ({ tool, params, recentObservations }) => {
  const r = checkFigureReplaceRequired({
    toolName: tool.name,
    params,
    observations: recentObservations,
  });
  return r.ok ? { ok: true } : { ok: false, kind: "reject", error: r.error };
};

/**
 * 只留两道会写出坏稿的拦截：
 * 用户正在改蓝图时不要写正文；主张没对上已有题录时不要为了挂编号去检索。
 * 阶段白名单、继续只能写、引用空转、先读后写都不再拦。
 */
export const intentGate: PreToolGate = ({
  state,
  tool,
  recentObservations,
}) => {
  const gates: Array<() => { ok: boolean; error?: string }> = [
    () => checkBlueprintReviseGate(state.messages ?? [], tool.name),
    () => checkDraftSearchGate(
      state.goal,
      tool.name,
      recentObservations,
      state.intentKind,
    ),
  ];
  for (const gate of gates) {
    const r = gate();
    if (!r.ok) return { ok: false, kind: "reject", error: r.error ?? "门禁未通过" };
  }
  return { ok: true };
};

/** 前置门禁链（在写前置自动补齐之前，按序短路） */
export const PRE_GATES: PreToolGate[] = [
  figureReplaceGate,
  intentGate,
];

export function evaluatePreGates(input: PreGateInput): GateVerdict {
  for (const gate of PRE_GATES) {
    const verdict = gate(input);
    if (!verdict.ok) return verdict;
  }
  return { ok: true };
}

/** 阶段门禁（写前置自动补齐之后执行） */
export const phaseGate: PreToolGate = ({ tool, params, agentContext, state }) => {
  const gate = checkAgentToolPhaseGate(tool.name, params, agentContext.projectSnapshot, {
    configApproved: (state.approvedCheckpointKinds ?? []).includes("config_confirm"),
    userGoal: state.goal,
  });
  return gate.ok ? { ok: true } : { ok: false, kind: "reject", error: gate.error };
};

export function evaluatePhaseGate(input: PreGateInput): GateVerdict {
  return phaseGate(input);
}

/** 后置门禁输入 */
export interface PostGateInput {
  tool: ToolDefinition;
  result: AgentToolResult;
  state: AgentGraphStateType;
  agentContext: AgentContext;
}

/**
 * 后置门禁裁决：
 * - break       → 记 observation + 停本轮（无实质进展）
 * - checkpoint  → agent/checkpoint + 暂停等用户（clarify / outline 批准）
 */
export type PostToolVerdict =
  | { ok: true }
  | { ok: false; kind: "break"; warning: string }
  | {
      ok: false;
      kind: "checkpoint";
      checkpoint: AgentCheckpointRequest;
      /** outline 批准时需同步 plan 焦点（clarify 检查点不需要，保持原行为） */
      updateFocus?: boolean;
    };

export type PostToolGate = (input: PostGateInput) => PostToolVerdict;

/** ask_user 澄清检查点：工具返回 needClarification → 暂停等用户回答 */
export const clarifyCheckpointGate: PostToolGate = ({ result }) => {
  const clarifyData = (result.data ?? null) as {
    needClarification?: boolean;
    question?: string;
  } | null;
  if (result.success && clarifyData?.needClarification && clarifyData.question) {
    return { ok: false, kind: "checkpoint", checkpoint: buildClarifyCheckpoint(clarifyData.question) };
  }
  return { ok: true };
};

function structureBlockedByOpenConfig(
  toolName: string,
  agentContext: AgentContext,
  approvedKinds: readonly AgentCheckpointKind[],
): boolean {
  if (toolName !== "generate_outline" && toolName !== "generate_writing_blueprint") return false;
  const snap = agentContext.projectSnapshot;
  if (!snap) return false;
  return !paperConfigSettled({
    hasPaperConfig: snap.hasPaperConfig,
    approvedKinds,
  });
}

/** 大纲批准检查点：写完待批准章节且未批准过 → 暂停。配置没确认时改停在配置问答。 */
export const outlineApproveGate: PostToolGate = ({ tool, result, state, agentContext }) => {
  if (
    result.success
    && structureBlockedByOpenConfig(
      tool.name,
      agentContext,
      state.approvedCheckpointKinds ?? [],
    )
  ) {
    return { ok: false, kind: "checkpoint", checkpoint: buildConfigCheckpoint() };
  }
  if (
    !shouldPauseForOutlineApprove({
      goal: state.goal,
      toolName: tool.name,
      toolSuccess: result.success,
      persisted: Boolean(
        result.data
        && typeof result.data === "object"
        && (result.data as { persisted?: unknown }).persisted !== false,
      ),
      approvedKinds: state.approvedCheckpointKinds ?? [],
    })
  ) {
    return { ok: true };
  }
  const preview = outlineTextFromToolData(result.data, result.summary ?? "");
  return { ok: false, kind: "checkpoint", checkpoint: buildOutlineCheckpoint(preview), updateFocus: true };
};

/** 蓝图写回后暂停，等人过目再写正文。配置没确认时改停在配置问答。 */
export const blueprintApproveGate: PostToolGate = ({ tool, result, state, agentContext }) => {
  if (
    result.success
    && structureBlockedByOpenConfig(
      tool.name,
      agentContext,
      state.approvedCheckpointKinds ?? [],
    )
  ) {
    return { ok: false, kind: "checkpoint", checkpoint: buildConfigCheckpoint() };
  }
  if (
    !shouldPauseForBlueprintApprove({
      goal: state.goal,
      toolName: tool.name,
      toolSuccess: result.success,
      persisted: Boolean(
        result.data
        && typeof result.data === "object"
        && (result.data as { persisted?: unknown }).persisted !== false,
      ),
      approvedKinds: state.approvedCheckpointKinds ?? [],
    })
  ) {
    return { ok: true };
  }
  const preview = blueprintPreviewFromToolData(result.data, result.summary ?? "");
  return { ok: false, kind: "checkpoint", checkpoint: buildBlueprintCheckpoint(preview), updateFocus: true };
};

/** 后置门禁链（工具执行后，按序短路） */
export const POST_GATES: PostToolGate[] = [
  clarifyCheckpointGate,
  outlineApproveGate,
  blueprintApproveGate,
];

export function evaluatePostGates(input: PostGateInput): PostToolVerdict {
  for (const gate of POST_GATES) {
    const verdict = gate(input);
    if (!verdict.ok) return verdict;
  }
  return { ok: true };
}
