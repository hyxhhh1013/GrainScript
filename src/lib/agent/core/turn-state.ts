import type {
  AgentSessionStatus,
  AgentTurnProjectState,
  AgentTurnState,
  AgentTurnTrigger,
} from "@/contracts/agent-session";
import type { AgentProjectSnapshot } from "@/lib/agent/project-loader";
import { projectFingerprint } from "@/lib/agent/core/antispam";

const TURN_STATE_CAP = 200;
const GOAL_CAP = 400;
const ORDER_CAP = 40;
const DIRECTION_CAP = 200;

export function summarizeProjectForTurn(
  snap: AgentProjectSnapshot | null | undefined,
): AgentTurnProjectState | null {
  if (!snap) return null;
  const order = snap.blueprintWritingOrder ?? [];
  const next = snap.nextWriteHint;
  return {
    title: snap.title,
    mode: snap.mode,
    language: snap.language,
    citationStyle: snap.citationStyle,
    ...(snap.researchDirection
      ? { researchDirection: snap.researchDirection.slice(0, DIRECTION_CAP) }
      : {}),
    entryMode: snap.agentEntryMode ?? null,
    currentPhase: snap.currentPhase,
    hasPaperConfig: snap.hasPaperConfig,
    outlineChars: snap.outline?.length ?? 0,
    references: snap.references?.length ?? 0,
    dataClaims: snap.dataClaims?.length ?? 0,
    hasWritingBlueprint: snap.hasWritingBlueprint,
    hasArgumentBlueprint: snap.hasArgumentBlueprint,
    ...(order.length ? { blueprintWritingOrder: order.slice(0, ORDER_CAP) } : {}),
    ...(next
      ? { nextWrite: next.subsectionPath || next.sectionKey, nextWriteKey: next.sectionKey }
      : {}),
    sections: (snap.sectionFills ?? []).map((s) => ({
      key: s.key,
      chars: s.chars,
      ...(s.refNums ? { refNums: s.refNums } : {}),
    })),
    fingerprint: projectFingerprint(snap),
  };
}

export function resolveTurnTrigger(input: {
  checkpoint: boolean;
  confirm: boolean;
  followUp: boolean;
  resume: boolean;
}): AgentTurnTrigger {
  if (input.checkpoint) return "checkpoint";
  if (input.confirm) return "confirm";
  if (input.followUp) return "follow_up";
  if (input.resume) return "resume";
  return "fresh";
}

export function lastUserIndex(transcript: readonly { kind: string }[]): number {
  for (let i = transcript.length - 1; i >= 0; i--) {
    if (transcript[i].kind === "user") return i;
  }
  return -1;
}

/** 反馈键：本轮是第几条用户发言（0 起）。与前端每次请求追加一条用户气泡一一对应。 */
export function countUserTurns(transcript: readonly { kind: string }[]): number {
  return transcript.filter((m) => m.kind === "user").length;
}

export function beginTurnState(
  prev: AgentTurnState[] | undefined,
  entry: Omit<AgentTurnState, "end" | "endedAt" | "status">,
): AgentTurnState[] {
  const goal = entry.goal.replace(/\s+/g, " ").trim().slice(0, GOAL_CAP);
  return [...(prev ?? []), { ...entry, goal }].slice(-TURN_STATE_CAP);
}

/** 写入最后一轮的结束状态；同一轮多次落终态时以最后一次为准 */
export function finishTurnState(
  list: AgentTurnState[],
  end: AgentTurnProjectState | null,
  status: AgentSessionStatus,
): AgentTurnState[] {
  if (list.length === 0) return list;
  const last = list[list.length - 1];
  return [...list.slice(0, -1), { ...last, end, endedAt: Date.now(), status }];
}
