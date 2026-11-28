/**
 * AgentSession 快照 — 可恢复 LangGraph 状态（W2-CHECKPOINT）
 * + 可选 uiTranscript 供前端历史回放
 */

import type { AgentCheckpointRequest, AgentConfirmRequest, AgentPlan, AgentSummary } from "@/contracts/agent";
import type { IntentKind } from "@/contracts/agent-intent";
import type { LLMMessage, ParsedToolCall } from "@/lib/agent/types";

export type AgentSessionStatus =
  | "running"
  | "interrupted"
  | "completed"
  | "error";

/** 前端对话气泡（与 hooks/use-agent 对齐） */
/** 反馈键：会话 id + 第几条用户发言（0 起） */
export interface AgentTurnKey {
  sessionId: string;
  userTurn: number;
}

export type AgentUiMessage =
  /** feedbackKey 只在前端打上，不落库 */
  | { kind: "user"; text: string; feedbackKey?: AgentTurnKey }
  | { kind: "thought"; text: string }
  | { kind: "action"; tool: string; params: Record<string, unknown> }
  | {
      kind: "observation";
      tool: string;
      summary?: string;
      error?: string;
      /** generate_chart 等工具返回的预览图 */
      imageUrl?: string;
      /** /plot 深链（机理图精修） */
      plotHref?: string;
      /** 就地改图时建议带的旧图 URL */
      replaceImageUrl?: string;
      /** 写入的章节 key（如 literature_body） */
      sectionKey?: string;
      /** replaced | appended */
      insertMode?: string;
      /** validate_citations 等结构化结果 */
      data?: unknown;
    }
  | { kind: "summary"; summary: AgentSummary }
  /** 多会话历史 /「新对话」分界（仅 UI，可不落库） */
  | { kind: "divider"; label?: string };

/**
 * write_section 执行中断点（W3-AP-WRITE-RESUME）。
 * 落在会话快照里，供 SSE 断开后续跑去重 / 沿用草稿，避免整段重跑烧 AI。
 */
export interface AgentActiveWrite {
  tool: "write_section";
  /** section+context+bullets+mode 指纹 */
  attemptKey: string;
  section: string;
  /** 原始工具参数（中断后补回 pendingToolCalls） */
  params: Record<string, unknown>;
  startedAt: number;
  updatedAt: number;
  status: "running" | "completed" | "aborted";
  stage?: string;
  draftChars: number;
  /** 阶段性 / 最终草稿（有上限，见 write-resume MAX_ACTIVE_WRITE_DRAFT_CHARS） */
  draftText?: string;
  pipelineMode?: "fast" | "full";
  references?: string[];
  completedSummary?: string;
}

export type AgentToolTraceVia =
  | "ok"
  | "fail"
  | "throw"
  | "unknown"
  | "pre-gate"
  | "post-gate"
  | "budget"
  | "phase-shadow"
  | "phase"
  | "wall";

/**
 * 会话工具轨迹（W3-AP-ARCH-02）：一次工具调用的结局。
 * 排障用（空转/乱搜时可一眼看「最近调了什么、成没成、为何失败」），不进写作侧栏。
 * 落快照时截断到 MAX_TOOL_TRACE 条。
 */
export interface AgentToolTrace {
  /** epoch ms */
  at: number;
  tool: string;
  ok: boolean;
  /** 该工具执行时的会话意图（跟聊继承；旧轨迹可能缺） */
  intentKind?: IntentKind | null;
  /** 失败/门禁原因，截断约 240 字；成功可缺 */
  reason?: string;
  /** 结局通道，便于按门禁/抛错聚合 */
  via?: AgentToolTraceVia;
  /** 工具 execute 耗时 ms（门禁拦截可缺） */
  ms?: number;
}

export type AgentTaskCardKind =
  | "user_goal"
  | "intent_hint"
  | "turn_task"
  | "followup_nudge"
  | "plan_continue"
  | "intent_nudge"
  | "announce_tool"
  | "figure_qa"
  | "reflect"
  | "system_other"
  | "phase_card";

/** 本轮催促（PHASE-06）：进状态卡，不进 messages。旧快照可缺。 */
export interface AgentTurnSignal {
  code: string;
  text: string;
  at: number;
}

/** 每轮喂给模型的任务/催促记账（W3-AP-REPLAY-02）。旧快照可缺。 */
export interface AgentTurnDigest {
  at: string;
  goal: string;
  intentKind: string | null;
  decision?: { action: string; source: "llm" | "fallback"; ms?: number };
  phase?: string;
  taskCards: Array<{ kind: AgentTaskCardKind; text: string }>;
  taskCardCount: number;
  gateIds: string[];
  nudgeIds: string[];
  wall?: string;
  systemHash: string;
  toolsHash: string;
  briefingHash?: string;
  toolSeq: string[];
}

/** 某一时刻的项目摘要（评测冻结初始/结束状态用，不含正文） */
export interface AgentTurnProjectState {
  title: string;
  mode: "review" | "research";
  language?: "zh" | "en";
  citationStyle?: string;
  researchDirection?: string;
  entryMode: string | null;
  currentPhase: number | null;
  hasPaperConfig: boolean;
  outlineChars: number;
  references: number;
  dataClaims: number;
  hasWritingBlueprint: boolean;
  hasArgumentBlueprint: boolean;
  blueprintWritingOrder?: string[];
  nextWrite?: string;
  /** 蓝图下一批所在的章节 key */
  nextWriteKey?: string;
  sections: Array<{ key: string; chars: number; refNums?: string }>;
  fingerprint: string;
}

export type AgentTurnTrigger = "fresh" | "follow_up" | "checkpoint" | "confirm" | "resume";

/** 每轮开始/结束的项目状态（评测采集；旧快照可缺） */
export interface AgentTurnState {
  at: number;
  /** 本轮用户发言在 uiTranscript 中的下标 */
  uiIndex: number;
  trigger: AgentTurnTrigger;
  goal: string;
  intentKind: string | null;
  attachmentIds?: string[];
  start: AgentTurnProjectState | null;
  end?: AgentTurnProjectState | null;
  endedAt?: number;
  status?: AgentSessionStatus;
}

export interface AgentSessionSnapshot {
  version: 1;
  messages: LLMMessage[];
  plan: AgentPlan | null;
  iteration: number;
  toolCallCount: number;
  toolSummaries: string[];
  /** 结构化工具结果（完成度判断用；旧快照可能缺失，读取时兜底为空数组） */
  observations: import("@/lib/agent/types").ToolObservation[];
  pendingToolCalls: ParsedToolCall[];
  finished: boolean;
  error: string | null;
  /** S2：等待中的检查点 */
  awaitingCheckpoint?: import("@/contracts/agent").AgentCheckpointRequest | null;
  /** 写工具人在环确认（如 import_reference） */
  awaitingConfirm?: import("@/contracts/agent").AgentConfirmRequest | null;
  /** 本会话已通过的检查点种类 */
  approvedCheckpointKinds?: import("@/contracts/agent").AgentCheckpointKind[];
  /** 面向用户的对话气泡（历史聊天） */
  uiTranscript?: AgentUiMessage[];
  /** 本会话工作记忆 */
  workMemory?: import("@/lib/agent/session/work-memory").AgentWorkMemory | null;
  /** 本会话附件 id（traceability；归属以 AgentAttachment.sessionId 为准） */
  attachmentIds?: string[];
  /** write_section 执行中 / 中断草稿（跟聊新目标时应清空） */
  activeWrite?: AgentActiveWrite | null;
  /** 本轮意图（跟聊短回复继承；旧快照缺省则本轮重判） */
  intentKind?: IntentKind | null;
  /** 跟聊时历史 observations 条数；意图完成度只看其后的工具 */
  intentObsOffset?: number;
  /** 最近工具轨迹（排障用；旧快照缺字段当 []） */
  toolTrace?: AgentToolTrace[];
  /** 本会话精读包（跟聊续写；旧快照可缺） */
  readingPack?: import("@/lib/agent/reading-pack").ReadingPackEntry[];
  /**
   * 撞墙后下一轮只许用这些工具（WALL-R）。用过一轮即清空。
   * 旧快照缺字段当 null。
   */
  restrictToolsOnce?: string[] | null;
  /** 每轮 digest（最近 20 条；旧快照可缺） */
  turnDigest?: AgentTurnDigest[];
  /** 每轮项目状态（评测采集；旧快照可缺） */
  turnStates?: AgentTurnState[];
  /** 本轮催促信号（PHASE-06；旧快照可缺） */
  turnSignals?: AgentTurnSignal[];
}

export interface AgentSessionListItem {
  id: string;
  goal: string;
  status: AgentSessionStatus;
  projectId: string | null;
  directionSlug: string | null;
  toolCallCount: number;
  updatedAt: string;
  createdAt: string;
  /** 请求 includeTranscript=1 时返回 */
  uiTranscript?: AgentUiMessage[];
  /** 历史恢复：服务端仍在等人确认时带回，避免刷新后只剩孤儿条 */
  awaitingCheckpoint?: AgentCheckpointRequest | null;
  awaitingConfirm?: AgentConfirmRequest | null;
  /** history=1 时返回：本人对各轮的反馈 */
  feedback?: import("@/contracts/agent-feedback").AgentTurnFeedback[];
}

export function isAgentSessionSnapshot(value: unknown): value is AgentSessionSnapshot {
  if (!value || typeof value !== "object") return false;
  const v = value as { version?: unknown; messages?: unknown };
  return v.version === 1 && Array.isArray(v.messages);
}

export function emptyAgentSessionSnapshot(goal: string): AgentSessionSnapshot {
  const trimmed = goal.trim();
  return {
    version: 1,
    messages: [{ role: "user", content: trimmed }],
    plan: null,
    iteration: 0,
    toolCallCount: 0,
    toolSummaries: [],
    observations: [],
    pendingToolCalls: [],
    finished: false,
    error: null,
    awaitingCheckpoint: null,
    awaitingConfirm: null,
    approvedCheckpointKinds: [],
    uiTranscript: trimmed ? [{ kind: "user", text: trimmed }] : [],
  };
}
