/**
 * 阶段状态卡（W3-AP-PHASE-05/06）：每轮一张替换式【当前状态】，不进 messages 历史。
 * 开关 AGENT_PHASE_CARD 默认关；关时 emitSteer 仍把催促写入 user 消息，行为与改前一致。
 */

import type { IntentKind } from "@/contracts/agent-intent";
import type { AgentPhaseId, AgentPhaseState } from "@/contracts/agent-phase";
import type { AgentTurnSignal } from "@/contracts/agent-session";
import type { LLMMessage } from "@/lib/agent/types";

export type { AgentTurnSignal };

export const PHASE_CARD_PREFIX =
  "【当前状态（系统，每轮更新；与历史中的旧提示冲突时以此为准）】";

const CARD_CAP = 600;

const PHASE_LABEL: Record<AgentPhaseId, string> = {
  config: "配置",
  literature: "文献",
  outline: "大纲",
  draft: "起草",
  citation: "引用",
  abstract: "摘要",
  review: "审查",
  diagnose: "诊断",
};

const STEER_PREFIXES = [
  "【本轮任务】",
  "【本轮约束】",
  "【此前要求】",
  "【系统】",
  "【当前状态",
  "System:",
];

export function isSteerMessageContent(content: string): boolean {
  const text = content.trim();
  return STEER_PREFIXES.some((prefix) => text.startsWith(prefix));
}

/** 从真正发给模型的历史里拿掉旧催促，只留用户原话和工具结果。 */
export function stripSteerFromLlmView(messages: readonly LLMMessage[]): LLMMessage[] {
  const out: LLMMessage[] = [];
  for (const message of messages) {
    if (message.role !== "user") {
      out.push(message);
      continue;
    }
    if (isSteerMessageContent(message.content)) continue;
    const glued = message.content.indexOf("\n\n【系统】");
    if (glued >= 0) {
      const kept = message.content.slice(0, glued).trim();
      if (kept) out.push({ ...message, content: kept });
      continue;
    }
    out.push(message);
  }
  return out;
}

export function upsertTurnSignal(
  signals: readonly AgentTurnSignal[],
  next: AgentTurnSignal,
): AgentTurnSignal[] {
  const index = signals.findIndex((item) => item.code === next.code);
  if (index < 0) return [...signals, next];
  const copy = signals.slice();
  copy[index] = next;
  return copy;
}

export function dropTurnSignals(
  signals: readonly AgentTurnSignal[],
  codes: readonly string[],
): AgentTurnSignal[] {
  const drop = new Set(codes);
  return signals.filter((item) => !drop.has(item.code));
}

export function emitSteer(input: {
  enabled: boolean;
  code: string;
  text: string;
  at?: number;
}): { message: LLMMessage | null; signal: AgentTurnSignal | null } {
  const text = input.text.trim();
  if (!text) return { message: null, signal: null };
  if (input.enabled) {
    return {
      message: null,
      signal: { code: input.code, text, at: input.at ?? Date.now() },
    };
  }
  return { message: { role: "user", content: input.text }, signal: null };
}

/** 开关开：写入 signals；关：push 到 messages。返回更新后的 signals。 */
export function applySteer(
  enabled: boolean,
  signals: readonly AgentTurnSignal[],
  messages: LLMMessage[],
  code: string,
  text: string,
): AgentTurnSignal[] {
  const out = emitSteer({ enabled, code, text });
  if (out.message) messages.push(out.message);
  if (out.signal) return upsertTurnSignal(signals, out.signal);
  return [...signals];
}

export function buildPhaseStateCard(input: {
  phaseState?: AgentPhaseState | null;
  turnSignals?: readonly AgentTurnSignal[];
  intentKind?: IntentKind | null;
  turnTask?: string | null;
}): LLMMessage | null {
  const phase = input.phaseState;
  const lines: string[] = [PHASE_CARD_PREFIX];
  const task = stripTurnTaskHeader(input.turnTask);
  if (phase) {
    const label = PHASE_LABEL[phase.phase] ?? phase.phase;
    const sub = phase.subStep ? ` / ${phase.subStep}` : "";
    lines.push(`阶段：${label}${sub}`);
    // 本轮任务在场时不再并列「下一步 / 完成条件」，避免文献阶段却要求出大纲。
    if (!task) {
      if (phase.nextAction) lines.push(`下一步：${phase.nextAction}`);
      if (phase.doneWhen) lines.push(`完成条件：${phase.doneWhen}`);
    }
  } else if (input.intentKind) {
    lines.push(`意图：${input.intentKind}`);
  }
  if (task) lines.push(`本轮任务：${task}`);
  const hints = (input.turnSignals ?? [])
    .filter((item) => item.text.trim())
    .sort((a, b) => a.at - b.at);
  if (hints.length > 0) {
    lines.push("本轮提示：");
    for (const hint of hints) {
      lines.push(`- ${clipLine(hint.text, 160)}`);
    }
  }
  let content = lines.join("\n").trim();
  if (!content || content === PHASE_CARD_PREFIX) return null;
  if (content.length > CARD_CAP) {
    content = `${content.slice(0, CARD_CAP - 1)}…`;
  }
  return { role: "user", content };
}

function stripTurnTaskHeader(text: string | null | undefined): string {
  const raw = (text ?? "").trim();
  if (!raw) return "";
  return raw
    .replace(/^【本轮(?:任务|约束)】[^\n]*\n?/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function clipLine(text: string, cap: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  if (one.length <= cap) return one;
  return `${one.slice(0, cap)}…`;
}
