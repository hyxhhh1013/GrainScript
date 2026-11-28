import { createHash } from "node:crypto";
import type {
  AgentTurnDigest,
  AgentTaskCardKind,
  AgentToolTrace,
} from "@/contracts/agent-session";
import type { LLMMessage } from "@/lib/agent/types";

const TEXT_CAP = 120;
const GOAL_CAP = 200;
const DIGEST_CAP = 20;

const SKIP_USER_PREFIXES = [
  "Tool result",
  "【已执行步骤摘要】",
  "【项目简报",
  "【写作蓝图",
  "【确认】",
  "【附件】",
];

export function clipDigestText(text: string, cap: number): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length <= cap) return trimmed;
  return `${trimmed.slice(0, cap)}…`;
}

export function hashPromptText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function classifyTaskCard(content: string): AgentTaskCardKind | null {
  const text = content.trim();
  if (!text) return null;
  if (SKIP_USER_PREFIXES.some((p) => text.startsWith(p))) return null;
  if (text.startsWith("【当前状态")) return "phase_card";
  if (text.startsWith("【本轮任务】") || text.startsWith("【本轮约束】")) return "turn_task";
  if (text.startsWith("【此前要求】")) return "system_other";
  if (text.startsWith("System:") && text.includes("质量未过线")) return "figure_qa";
  if (text.startsWith("【系统】计划尚有未完成")) return "plan_continue";
  if (text.startsWith("【系统】你刚说要")) return "announce_tool";
  if (text.startsWith("【系统】你刚写入了") || text.startsWith("【系统】引用核查")) {
    return "reflect";
  }
  if (text.startsWith("【系统】本轮是") || text.startsWith("【系统】academic-paper")) {
    return "intent_nudge";
  }
  if (text.startsWith("【系统】用户说「继续」")) return "followup_nudge";
  if (text.startsWith("【系统】")) return "system_other";
  if (text.includes("\n\n【系统】")) return "intent_hint";
  return "user_goal";
}

export function collectTaskCards(
  messages: readonly LLMMessage[],
): AgentTurnDigest["taskCards"] {
  const cards: AgentTurnDigest["taskCards"] = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    const kind = classifyTaskCard(message.content);
    if (!kind) continue;
    cards.push({ kind, text: clipDigestText(message.content, TEXT_CAP) });
  }
  return cards;
}

function gateIdsFromTrace(trace: readonly AgentToolTrace[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const row of trace) {
    if (row.ok) continue;
    const via = row.via ?? "unknown";
    if (via === "ok") continue;
    const key = via;
    if (seen.has(key)) continue;
    seen.add(key);
    ids.push(key);
  }
  return ids;
}

function nudgeIdsFromCards(cards: AgentTurnDigest["taskCards"]): string[] {
  const continueKinds: AgentTaskCardKind[] = [
    "plan_continue",
    "intent_nudge",
    "announce_tool",
    "figure_qa",
    "reflect",
    "followup_nudge",
  ];
  return [...new Set(cards.filter((c) => continueKinds.includes(c.kind)).map((c) => c.kind))];
}

function wallFromTrace(trace: readonly AgentToolTrace[]): string | undefined {
  const hit = [...trace].reverse().find((row) =>
    row.tool === "antispam"
    || row.tool === "gate_bounce"
    || row.tool === "figure_qa"
    || row.tool === "figure_qa_wall"
    || row.via === "wall",
  );
  return hit?.tool;
}

export function buildTurnDigest(input: {
  goal: string;
  intentKind: string | null;
  decision?: { action: string; source: "llm" | "fallback"; ms?: number };
  phase?: string;
  messages: readonly LLMMessage[];
  toolTrace: readonly AgentToolTrace[];
}): AgentTurnDigest {
  const taskCards = collectTaskCards(input.messages);
  const system = input.messages.find((m) => m.role === "system")?.content ?? "";
  const briefing = input.messages.find((m) => m.content.startsWith("【项目简报"))?.content ?? "";
  const toolsSection = system.split("可用工具：")[1] ?? system;
  const wall = wallFromTrace(input.toolTrace);
  return {
    at: new Date().toISOString(),
    goal: clipDigestText(input.goal, GOAL_CAP),
    intentKind: input.intentKind,
    ...(input.decision ? { decision: input.decision } : {}),
    ...(input.phase ? { phase: input.phase } : {}),
    taskCards,
    taskCardCount: taskCards.length,
    gateIds: gateIdsFromTrace(input.toolTrace),
    nudgeIds: nudgeIdsFromCards(taskCards),
    ...(wall ? { wall } : {}),
    systemHash: hashPromptText(system),
    toolsHash: hashPromptText(toolsSection),
    ...(briefing ? { briefingHash: hashPromptText(briefing) } : {}),
    toolSeq: input.toolTrace.map((row) => row.tool),
  };
}

export function appendTurnDigest(
  prev: AgentTurnDigest[] | undefined,
  entry: AgentTurnDigest,
): AgentTurnDigest[] {
  return [...(prev ?? []), entry].slice(-DIGEST_CAP);
}
