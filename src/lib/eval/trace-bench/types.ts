import type { AgentPhaseId } from "@/contracts/agent-phase";
import type { IntentKind } from "@/contracts/agent-intent";
import type { EvidenceClaim } from "@/contracts/data-source";

/**
 * 从线上会话冻出来的一条评测任务。
 * observed 只记录当时发生了什么，不是标准答案。
 * expect 是现在这套编排应该给出的结果。
 */
export interface TraceSource {
  sessionId: string;
  observedAt: string;
  /** 当时工具轨迹里的结论 */
  observed: string;
}

export interface TraceToolStep {
  tool: string;
  params: Record<string, unknown>;
  /** 轨迹里没有参数时，按当时用户附件或报错重建，并在任务 note 里写明 */
  paramsSource: "recorded" | "reconstructed";
}

interface TraceTaskBase {
  id: string;
  source: TraceSource;
  /** 用户原话，不改写 */
  goal: string;
}

/** 把当时的工具尝试再送进当前门禁。 */
export interface GateTraceTask extends TraceTaskBase {
  kind: "gate";
  intentKind?: IntentKind | null;
  /** 用户消息原文，给蓝图修订这类要看历史的门禁用 */
  userMessages?: string[];
  project?: {
    mode?: "review" | "research";
    outlineReady?: boolean;
    hasWritingBlueprint?: boolean;
    hasPaperConfig?: boolean;
    entryMode?: "full" | "outline_ready" | "data_ready" | null;
    claimCount?: number;
  };
  /** 影子开关按当时后台的开法重放 */
  phaseMode?: "off" | "shadow";
  phase?: AgentPhaseId;
  steps: TraceToolStep[];
  /** 工具成功但项目没变时，后置空转门禁要不要停轮 */
  stagnantReads?: number;
  expect: {
    decision: "allow" | "block";
    reasonIncludes?: string;
    shadowMustBeNull?: boolean;
  };
}

/** 阶段卡是否还在同一轮里给出两套互相打架的指令。 */
export interface CardTraceTask extends TraceTaskBase {
  kind: "card";
  phase: AgentPhaseId;
  nextAction: string;
  doneWhen: string;
  turnTask: string;
  expect: {
    mustNotContain: string[];
  };
}

/**
 * 结果章数字。数字来自用户原话；句子是按这些数字重建的，因为轨迹里没有正文。
 */
export interface NumberTraceTask extends TraceTaskBase {
  kind: "result_numbers";
  draft: string;
  draftSource: "reconstructed";
  claims: EvidenceClaim[];
  expect: {
    decision: "allow" | "block";
    reasonIncludes?: string;
  };
}

export type TraceTask = GateTraceTask | CardTraceTask | NumberTraceTask;
