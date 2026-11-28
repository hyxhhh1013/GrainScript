/** Agent 单轮回复反馈（赞 / 踩 + 原因）。键：会话 id + 第几条用户发言。 */

export const AGENT_FEEDBACK_TAGS = [
  "not_followed",
  "wrong_facts",
  "stuck",
  "poor_writing",
  "too_slow",
] as const;

export type AgentFeedbackTag = (typeof AGENT_FEEDBACK_TAGS)[number];

export const AGENT_FEEDBACK_TAG_LABEL: Record<AgentFeedbackTag, string> = {
  not_followed: "没按我说的做",
  wrong_facts: "数字或引用不对",
  stuck: "卡住了 / 在空转",
  poor_writing: "写得不好",
  too_slow: "太慢",
};

export type AgentFeedbackRating = "up" | "down";

export const AGENT_FEEDBACK_COMMENT_MAX = 500;

export interface AgentTurnFeedback {
  userTurn: number;
  rating: AgentFeedbackRating;
  tags: AgentFeedbackTag[];
  comment?: string;
}

/** rating 为 null 表示撤销 */
export interface AgentFeedbackInput {
  userTurn: number;
  rating: AgentFeedbackRating | null;
  tags?: AgentFeedbackTag[];
  comment?: string;
}

export function isAgentFeedbackTag(value: unknown): value is AgentFeedbackTag {
  return typeof value === "string" && (AGENT_FEEDBACK_TAGS as readonly string[]).includes(value);
}
