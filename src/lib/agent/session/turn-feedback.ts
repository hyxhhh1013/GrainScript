import type { AgentTurnKey, AgentUiMessage } from "@/contracts/agent-session";
import { READ_ONLY_TOOLS } from "@/lib/agent/read-only-tools";
import { splitExecSummary } from "@/lib/agent/split-exec-summary";

export function turnKeyId(key: AgentTurnKey): string {
  return `${key.sessionId}:${key.userTurn}`;
}

/** 文字回复短于此且没改动项目的轮次（确认卡后只停一下、简单应答）不放反馈栏 */
export const FEEDBACK_MIN_REPLY_CHARS = 40;

export interface TurnFeedbackSlots {
  /** 在这条消息（用户气泡或分隔线）之前，给上一轮放反馈栏 */
  before: Map<number, AgentTurnKey>;
  /** 最后一轮已结束时放在列表末尾 */
  tail: AgentTurnKey | null;
  /** 每轮可复制的助手正文（优先取 summary 去执行摘要后的正文，否则退回 thought） */
  replyText: Map<string, string>;
}

/**
 * 一轮 = 一条用户气泡到下一条之前。已结束、且做出了东西的轮次才可反馈：
 * 成功调用过改项目的工具，或文字回复（thought / summary）不少于 FEEDBACK_MIN_REPLY_CHARS。
 */
export function computeTurnFeedbackSlots(
  messages: readonly AgentUiMessage[],
  running: boolean,
): TurnFeedbackSlots {
  const before = new Map<number, AgentTurnKey>();
  const replyText = new Map<string, string>();
  let key: AgentTurnKey | null = null;
  let replyChars = 0;
  let changed = false;
  let summaries: string[] = [];
  let thoughts: string[] = [];
  const worthAsking = () => changed || replyChars >= FEEDBACK_MIN_REPLY_CHARS;
  const recordReplyText = (turnKey: AgentTurnKey) => {
    const joined = (summaries.length > 0 ? summaries : thoughts).join("\n\n").trim();
    if (joined) replyText.set(turnKeyId(turnKey), joined);
  };
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.kind === "user" || m.kind === "divider") {
      if (key && worthAsking()) {
        before.set(i, key);
        recordReplyText(key);
      }
      key = m.kind === "user" ? m.feedbackKey ?? null : null;
      replyChars = 0;
      changed = false;
      summaries = [];
      thoughts = [];
      continue;
    }
    if (m.kind === "thought") {
      const trimmed = m.text.trim();
      replyChars += trimmed.length;
      if (trimmed) thoughts.push(trimmed);
    } else if (m.kind === "summary") {
      const raw = m.summary.text.trim();
      replyChars += raw.length;
      const body = splitExecSummary(raw).body.trim() || raw;
      if (body) summaries.push(body);
    } else if (m.kind === "observation" && !m.error && !READ_ONLY_TOOLS.has(m.tool)) {
      changed = true;
    }
  }
  const tail = !running && key && worthAsking() ? key : null;
  if (tail) recordReplyText(tail);
  return { before, tail, replyText };
}
