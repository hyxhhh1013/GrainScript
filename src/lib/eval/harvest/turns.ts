/**
 * 线上会话 → 按用户轮切开的评测候选。纯函数，不连库、不调模型。
 * 采集脚本：scripts/eval/harvest-sessions.ts（落到仓库外私有目录）。
 */
import { createHash } from "node:crypto";
import {
  isAgentSessionSnapshot,
  type AgentToolTrace,
  type AgentTurnProjectState,
  type AgentTurnState,
  type AgentTurnTrigger,
  type AgentUiMessage,
} from "@/contracts/agent-session";
import type { AgentTurnFeedback } from "@/contracts/agent-feedback";
import { classifyTurn } from "@/lib/ops/ops-loop-scan";
import { READ_ONLY_TOOLS } from "@/lib/agent/read-only-tools";

const PARAM_STRING_CAP = 4000;
const DATA_JSON_CAP = 4000;
const REPLY_CAP = 600;

const SHORT_REPLY = /^(继续|继续写|接着写|接着|好|好的|可以|行|嗯|是|是的|对|ok|1|2|3|4|a|b|c|d)[。！!.\s]*$/i;
const CORRECTION = /不对|不是|错了|重新|别再|不要再|怎么又|为什么(没|不)|还是没|没有(写|生成|保存|导入)|看不到|没反应/;

export type HarvestTurnKind = AgentTurnTrigger | "message";

export interface HarvestAction {
  tool: string;
  params: Record<string, unknown>;
}

export interface HarvestObservation {
  tool: string;
  ok: boolean;
  summary?: string;
  error?: string;
  sectionKey?: string;
  insertMode?: string;
  data?: unknown;
}

export interface HarvestTurn {
  turn: number;
  uiIndex: number;
  /** 第几条用户发言（反馈键）；会话开头无用户行时为 null */
  userTurn: number | null;
  kind: HarvestTurnKind;
  user: string;
  intentKind: string | null;
  actions: HarvestAction[];
  observations: HarvestObservation[];
  reply?: string;
  start?: AgentTurnProjectState | null;
  end?: AgentTurnProjectState | null;
  attachmentIds?: string[];
  /** 本轮结束时的会话状态（仅有 turnStates 的会话） */
  status?: string;
  /** 没有实录 start 时，从此前对话推出的事实（只记能确认的） */
  recon?: ReconstructedFacts;
  feedback?: AgentTurnFeedback;
  signals: string[];
}

export interface ReconstructedFacts {
  source: "reconstructed";
  phase?: number;
  references?: number;
  claims?: "none" | "some";
  hasOutline?: boolean;
  hasBlueprint?: boolean;
  /** 此前成功写回过的节 */
  writtenSections: string[];
  /** 此前通过的确认卡 */
  approved: string[];
  /** 最近一次 inspect_project 摘要及距今轮数 */
  lastInspect?: { summary: string; turnsAgo: number };
}

export interface HarvestSessionRow {
  id: string;
  userId: string;
  projectId: string | null;
  status: string;
  goal: string;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  snapshot: unknown;
}

export interface HarvestSession {
  sessionId: string;
  userKey: string;
  projectKey: string | null;
  status: string;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  intentKind: string | null;
  hasTurnStates: boolean;
  turns: HarvestTurn[];
  toolTrace: AgentToolTrace[];
}

export const SIGNAL_LABEL: Record<string, string> = {
  user_down: "用户点了踩",
  user_up: "用户点了赞",
  turn_stopped: "本轮停在中断且后面不是确认卡（用户停止或连接断开）",
  short_reply: "用户只回了一两个字",
  tool_error: "本轮有工具失败",
  continue_no_progress: "短回复后项目没有任何推进",
  user_correction_next: "下一轮用户在纠正或抱怨",
  session_error: "会话以报错结束",
  session_interrupted: "会话停在中断",
  session_running: "会话仍标着 running",
};

export function anonKey(value: string): string {
  return createHash("sha256").update(`grainscript-eval:${value}`).digest("hex").slice(0, 12);
}

/** 参数回放要原样解析的字段，不截断 */
const UNCLIPPED_PARAMS = new Set(["sectionSpec", "bullets"]);

function clipParams(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    out[key] = typeof value === "string" && value.length > PARAM_STRING_CAP && !UNCLIPPED_PARAMS.has(key)
      ? `${value.slice(0, PARAM_STRING_CAP)}…(${value.length} chars)`
      : value;
  }
  return out;
}

function clipData(data: unknown): unknown {
  if (data === undefined) return undefined;
  const text = JSON.stringify(data) ?? "";
  return text.length > DATA_JSON_CAP ? `(omitted ${text.length} chars)` : data;
}

function kindOfUserLine(text: string): HarvestTurnKind {
  if (text.startsWith("【检查点】") || text.startsWith("【用户回答】")) return "checkpoint";
  if (text.startsWith("确认执行：")) return "confirm";
  if (text === "继续上次中断的任务") return "resume";
  return "message";
}

function isUserTyped(kind: HarvestTurnKind): boolean {
  return kind === "message" || kind === "fresh" || kind === "follow_up";
}

function madeProgress(turn: HarvestTurn): boolean {
  if (turn.start && turn.end) return turn.start.fingerprint !== turn.end.fingerprint;
  return turn.observations.some((obs) => obs.ok && !READ_ONLY_TOOLS.has(obs.tool));
}

export function splitHarvestTurns(
  ui: readonly AgentUiMessage[],
  states: readonly AgentTurnState[] = [],
  fallbackIntent: string | null = null,
): HarvestTurn[] {
  const byIndex = new Map(states.map((s) => [s.uiIndex, s]));
  const turns: HarvestTurn[] = [];
  let cur: HarvestTurn | null = null;
  let userLines = 0;
  const open = (uiIndex: number, user: string, userTurn: number | null): HarvestTurn => {
    const state = byIndex.get(uiIndex);
    const turn: HarvestTurn = {
      turn: turns.length,
      uiIndex,
      userTurn,
      kind: state?.trigger ?? kindOfUserLine(user),
      user,
      intentKind: state?.intentKind ?? fallbackIntent,
      actions: [],
      observations: [],
      signals: [],
      ...(state ? { start: state.start, end: state.end ?? null } : {}),
      ...(state?.attachmentIds?.length ? { attachmentIds: state.attachmentIds } : {}),
      ...(state?.status ? { status: state.status } : {}),
    };
    turns.push(turn);
    return turn;
  };
  ui.forEach((message, index) => {
    if (message.kind === "divider") return;
    if (message.kind === "user") {
      cur = open(index, message.text, userLines++);
      return;
    }
    const turn: HarvestTurn = cur ?? open(-1, "(会话开头)", null);
    cur = turn;
    if (message.kind === "action") {
      turn.actions.push({ tool: message.tool, params: clipParams(message.params ?? {}) });
    } else if (message.kind === "observation") {
      const data = clipData(message.data);
      turn.observations.push({
        tool: message.tool,
        ok: !message.error,
        ...(message.summary ? { summary: message.summary } : {}),
        ...(message.error ? { error: message.error } : {}),
        ...(message.sectionKey ? { sectionKey: message.sectionKey } : {}),
        ...(message.insertMode ? { insertMode: message.insertMode } : {}),
        ...(data !== undefined ? { data } : {}),
      });
    } else if (message.kind === "thought" && message.text.trim()) {
      turn.reply = message.text.trim().slice(0, REPLY_CAP);
    } else if (message.kind === "summary" && message.summary.text?.trim()) {
      turn.reply = message.summary.text.trim().slice(0, REPLY_CAP);
    }
  });
  return turns;
}

const WRITE_BACK_TOOLS = new Set(["write_section", "refine_content", "write_bilingual_abstract"]);

/** 旧会话没有 turnStates：按时间顺序累积此前轮次能确认的事实，挂到每轮开头 */
export function reconstructTurnFacts(turns: HarvestTurn[]): HarvestTurn[] {
  const facts: ReconstructedFacts = { source: "reconstructed", writtenSections: [], approved: [] };
  let inspectTurn = -1;
  return turns.map((turn, index) => {
    const snapshot: ReconstructedFacts = {
      ...facts,
      writtenSections: [...facts.writtenSections],
      approved: [...facts.approved],
      ...(facts.lastInspect
        ? { lastInspect: { summary: facts.lastInspect.summary, turnsAgo: index - inspectTurn } }
        : {}),
    };
    if (turn.kind === "checkpoint") {
      const what = turn.user.includes("已批准写作蓝图")
        ? "blueprint"
        : turn.user.includes("已批准大纲")
          ? "outline"
          : /已通过问答保存论文配置|跳过配置问答/.test(turn.user)
            ? "config"
            : null;
      if (what && !facts.approved.includes(what)) facts.approved.push(what);
    }
    for (const obs of turn.observations) {
      if (!obs.ok) continue;
      if (obs.tool === "inspect_project" && obs.summary) {
        const phase = /阶段\s*(\d+)/.exec(obs.summary);
        const refs = /文献\s*(\d+)/.exec(obs.summary);
        if (phase) facts.phase = Number(phase[1]);
        if (refs) facts.references = Number(refs[1]);
        if (obs.summary.includes("无 dataClaims")) facts.claims = "none";
        else if (obs.summary.includes("声明样例")) facts.claims = "some";
        facts.lastInspect = { summary: obs.summary.slice(0, 400), turnsAgo: 0 };
        inspectTurn = index;
      }
      if (obs.tool === "generate_outline") facts.hasOutline = true;
      if (obs.tool === "generate_writing_blueprint") facts.hasBlueprint = true;
      if (obs.tool === "ingest_project_data") facts.claims = "some";
      if (WRITE_BACK_TOOLS.has(obs.tool)) {
        const key = obs.sectionKey ?? (obs.tool === "write_bilingual_abstract" ? "abstract" : undefined);
        if (key && !facts.writtenSections.includes(key)) facts.writtenSections.push(key);
      }
    }
    return turn.start ? turn : { ...turn, recon: snapshot };
  });
}

export function tagHarvestSignals(turns: HarvestTurn[], status: string): HarvestTurn[] {
  turns.forEach((turn, index) => {
    const signals = classifyTurn({
      user: turn.user,
      actions: turn.actions.map((a) => ({ kind: "action", tool: a.tool, params: a.params })),
      observations: turn.observations.map((o) => ({ kind: "observation", tool: o.tool, error: o.error })),
    });
    if (turn.feedback?.rating === "down") signals.unshift("user_down");
    if (turn.feedback?.rating === "up") signals.push("user_up");
    const short = isUserTyped(turn.kind) && SHORT_REPLY.test(turn.user.trim());
    if (short) signals.push("short_reply");
    if (turn.observations.some((o) => !o.ok)) signals.push("tool_error");
    if (short && !madeProgress(turn)) signals.push("continue_no_progress");
    const next = turns[index + 1];
    if (turn.status === "interrupted" && next?.kind !== "checkpoint" && next?.kind !== "confirm") {
      signals.push("turn_stopped");
    }
    if (next && isUserTyped(next.kind) && CORRECTION.test(next.user)) {
      signals.push("user_correction_next");
    }
    if (index === turns.length - 1) {
      if (status === "error") signals.push("session_error");
      if (status === "interrupted") signals.push("session_interrupted");
      if (status === "running") signals.push("session_running");
    }
    turn.signals = signals;
  });
  return turns;
}

export function harvestSession(
  row: HarvestSessionRow,
  feedback: readonly AgentTurnFeedback[] = [],
): HarvestSession {
  const snap = isAgentSessionSnapshot(row.snapshot) ? row.snapshot : null;
  const intent = snap?.intentKind ?? null;
  const states = snap?.turnStates ?? [];
  const byTurn = new Map(feedback.map((f) => [f.userTurn, f]));
  const split = splitHarvestTurns(snap?.uiTranscript ?? [], states, intent).map((turn) => {
    const fb = turn.userTurn === null ? undefined : byTurn.get(turn.userTurn);
    return fb ? { ...turn, feedback: fb } : turn;
  });
  const turns = tagHarvestSignals(reconstructTurnFacts(split), row.status);
  return {
    sessionId: row.id,
    userKey: anonKey(row.userId),
    projectKey: row.projectId ? anonKey(row.projectId) : null,
    status: row.status,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    intentKind: intent,
    hasTurnStates: states.length > 0,
    turns,
    toolTrace: snap?.toolTrace ?? [],
  };
}
