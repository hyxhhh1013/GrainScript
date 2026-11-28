import type { AgentCheckpointKind } from "@/contracts/agent";
import type { AgentTurnFeedback } from "@/contracts/agent-feedback";
import type { AgentTurnProjectState, AgentUiMessage } from "@/contracts/agent-session";
import type { HarvestObservation, ReconstructedFacts } from "@/lib/eval/harvest/turns";

/** 本轮怎么进来的。确认执行、断点续跑暂不回放。 */
export type DecisionTrigger = "fresh" | "follow_up" | "checkpoint";

export interface DecisionCheckpoint {
  kind: AgentCheckpointKind;
  decision: "approve" | "revise";
  note?: string;
}

export interface DecisionCall {
  tool: string;
  params: Record<string, unknown>;
}

/** 「只回话」与「追问」也算一种决策 */
export const DECISION_REPLY = "reply";
export const DECISION_ASK = "ask_user";

export interface DecisionLabel {
  /** draft = 脚本预填待人看；labeled = 人确认过，进回归集；holdout = 人确认过，只做最终检验；skip = 不用 */
  status: "draft" | "labeled" | "holdout" | "skip";
  /** 本轮第一个决策应是其中之一：改项目的工具名、`reply` 或 `ask_user` */
  expectAct: string[];
  /** 本轮任何时候都不该尝试的工具 */
  mustNot?: string[];
  /** 做决策前必须先调过的只读工具 */
  readFirst?: string[];
  /** 决策工具的参数：字段转成字符串后须相等 */
  paramEquals?: Record<string, string | number | boolean>;
  /** 决策工具的参数：字段转成字符串后须包含 */
  paramIncludes?: Record<string, string>;
  /** 人写的「应该怎样」 */
  note?: string;
  /** 预填依据（脚本写，人可删） */
  draftReason?: string;
}

export interface DecisionTask {
  id: string;
  source: {
    sessionId: string;
    turn: number;
    userTurn: number | null;
    observedAt: string;
    signals: string[];
    feedback?: AgentTurnFeedback;
  };
  trigger: DecisionTrigger;
  /** 用户这一句（checkpoint 时为卡片上的决定原文） */
  user: string;
  checkpoint?: DecisionCheckpoint;
  intentKind: string | null;
  /** 上一轮的意图（跟聊继承用） */
  prevIntentKind: string | null;
  /** 本轮之前的对话（已按轮重建，工具参数与结果可能被截断） */
  history: AgentUiMessage[];
  project: {
    /** recorded = 线上实录的本轮开始状态；reconstructed = 从此前对话推出；none = 无项目信息 */
    fidelity: "recorded" | "reconstructed" | "none";
    state: AgentTurnProjectState | null;
    recon: ReconstructedFacts | null;
  };
  /** 本轮线上的只读工具结果，回放时同名工具按顺序喂回 */
  recordedReads: HarvestObservation[];
  /** 线上本轮实际做法，只供对照，不参与评分 */
  observed: { act: string; call: DecisionCall | null; tools: string[]; reply?: string };
  label: DecisionLabel;
}

export interface DecisionAttempt extends DecisionCall {
  /** 被门禁或参数校验挡下，没真正执行 */
  blocked: boolean;
  error?: string;
}

export interface DecisionRun {
  /** 工具名、`reply`、`ask_user`；跑挂或超步数时为 `error` / `limit` */
  act: string;
  call: DecisionCall | null;
  attempts: DecisionAttempt[];
  reply?: string;
  error?: string;
  ms: number;
}

export interface DecisionGrade {
  pass: boolean;
  failures: string[];
}
