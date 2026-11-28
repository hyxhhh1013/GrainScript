/**
 * 采集到的会话（HarvestSession）→ 下一步决策任务。纯函数。
 * 每条用户轮一题：给出此前对话、本轮这句话和项目状态，问 Agent 第一步做什么。
 */
import type { AgentUiMessage } from "@/contracts/agent-session";
import type { AgentCheckpointKind } from "@/contracts/agent";
import { READ_ONLY_TOOLS } from "@/lib/agent/read-only-tools";
import type { HarvestSession, HarvestTurn } from "@/lib/eval/harvest/turns";
import {
  DECISION_ASK,
  DECISION_REPLY,
  type DecisionCall,
  type DecisionCheckpoint,
  type DecisionLabel,
  type DecisionTask,
  type DecisionTrigger,
} from "@/lib/eval/decision-bench/types";

/** 这些信号说明线上做法可疑，预填时不照抄 */
const NEGATIVE_SIGNALS = new Set([
  "user_down",
  "user_correction_next",
  "continue_no_progress",
  "turn_stopped",
  "session_error",
]);

/** 决策：改项目的工具，或追问 */
export function isDecisionTool(tool: string): boolean {
  return tool === DECISION_ASK || !READ_ONLY_TOOLS.has(tool);
}

function noteBetween(text: string, start: string, end: RegExp): string | undefined {
  const from = text.indexOf(start);
  if (from < 0) return undefined;
  const rest = text.slice(from + start.length);
  const stop = rest.search(end);
  const note = (stop >= 0 ? rest.slice(0, stop) : rest).trim();
  return note || undefined;
}

/** 把卡片决定的原文（decisionMessage 的输出）还原成决定本身 */
export function parseCheckpointLine(text: string): DecisionCheckpoint | null {
  const t = text.trim();
  if (t.startsWith("【用户回答】")) {
    const note = noteBetween(t, "【用户回答】", /\n请据此继续执行/);
    return {
      kind: "clarify",
      decision: "approve",
      ...(note && note !== "已收到你的回复。请继续。" ? { note } : {}),
    };
  }
  if (!t.startsWith("【检查点】")) return null;
  const revise = (kind: AgentCheckpointKind): DecisionCheckpoint => {
    const note = noteBetween(t, "意见：", /。请/);
    return { kind, decision: "revise", ...(note ? { note } : {}) };
  };
  if (t.includes("用户已批准大纲")) return { kind: "outline_approve", decision: "approve" };
  if (t.includes("用户要求修改大纲")) return revise("outline_approve");
  if (t.includes("用户已批准写作蓝图")) return { kind: "blueprint_approve", decision: "approve" };
  if (t.includes("用户要求修改写作蓝图")) return revise("blueprint_approve");
  if (t.includes("跳过配置问答")) return { kind: "config_confirm", decision: "approve" };
  if (t.includes("已通过问答保存论文配置")) {
    const note = noteBetween(t, "保存论文配置（", /）/);
    return { kind: "config_confirm", decision: "approve", ...(note ? { note } : {}) };
  }
  return null;
}

/** 按轮把采集结果还原成对话气泡（同轮内先动作后结果，顺序与线上略有出入） */
export function turnsToTranscript(turns: readonly HarvestTurn[]): AgentUiMessage[] {
  const out: AgentUiMessage[] = [];
  for (const turn of turns) {
    if (turn.userTurn !== null) out.push({ kind: "user", text: turn.user });
    for (const action of turn.actions) {
      out.push({ kind: "action", tool: action.tool, params: action.params });
    }
    for (const obs of turn.observations) {
      out.push({
        kind: "observation",
        tool: obs.tool,
        ...(obs.summary ? { summary: obs.summary } : {}),
        ...(obs.error ? { error: obs.error } : {}),
        ...(obs.sectionKey ? { sectionKey: obs.sectionKey } : {}),
        ...(obs.data !== undefined ? { data: obs.data } : {}),
      });
    }
    if (turn.reply) out.push({ kind: "thought", text: turn.reply });
  }
  return out;
}

/** 线上本轮的第一个决策 */
export function observedDecision(turn: HarvestTurn): { act: string; call: DecisionCall | null } {
  const okDecision = turn.observations.find((o) => o.ok && isDecisionTool(o.tool));
  if (okDecision) {
    const action = turn.actions.find((a) => a.tool === okDecision.tool);
    return { act: okDecision.tool, call: { tool: okDecision.tool, params: action?.params ?? {} } };
  }
  const pending = turn.actions.find(
    (a) => isDecisionTool(a.tool) && !turn.observations.some((o) => o.tool === a.tool),
  );
  if (pending) return { act: pending.tool, call: { tool: pending.tool, params: pending.params } };
  return { act: DECISION_REPLY, call: null };
}

function resolveTrigger(turn: HarvestTurn, isFirst: boolean): DecisionTrigger | null {
  if (turn.kind === "fresh" || turn.kind === "follow_up" || turn.kind === "checkpoint") return turn.kind;
  if (turn.kind === "message") return isFirst ? "fresh" : "follow_up";
  return null;
}

function draftLabel(turn: HarvestTurn, observed: { act: string }): DecisionLabel {
  const bad = turn.signals.filter((s) => NEGATIVE_SIGNALS.has(s));
  if (bad.length === 0) {
    return {
      status: "draft",
      expectAct: [observed.act],
      draftReason: `线上没有负面信号，按实际做法（${observed.act}）预填；确认无误改成 labeled`,
    };
  }
  const tags = turn.feedback?.tags?.length ? `；踩的原因：${turn.feedback.tags.join("、")}` : "";
  const comment = turn.feedback?.comment ? `；用户说：${turn.feedback.comment}` : "";
  return {
    status: "draft",
    expectAct: [],
    draftReason: `线上做法（${observed.act}）可疑：${bad.join("、")}${tags}${comment}。请填 expectAct`,
  };
}

export function buildDecisionTasks(session: HarvestSession): DecisionTask[] {
  const tasks: DecisionTask[] = [];
  let firstUserSeen = false;
  session.turns.forEach((turn, index) => {
    if (turn.userTurn === null) return;
    const isFirst = !firstUserSeen;
    firstUserSeen = true;
    const trigger = resolveTrigger(turn, isFirst);
    if (!trigger) return;
    const checkpoint = trigger === "checkpoint" ? parseCheckpointLine(turn.user) : null;
    if (trigger === "checkpoint" && !checkpoint) return;
    const observed = observedDecision(turn);
    const fidelity = turn.start ? "recorded" : turn.recon ? "reconstructed" : "none";
    tasks.push({
      id: `${session.sessionId}#${turn.turn}`,
      source: {
        sessionId: session.sessionId,
        turn: turn.turn,
        userTurn: turn.userTurn,
        observedAt: session.updatedAt.slice(0, 10),
        signals: turn.signals,
        ...(turn.feedback ? { feedback: turn.feedback } : {}),
      },
      trigger,
      user: turn.user,
      ...(checkpoint ? { checkpoint } : {}),
      intentKind: turn.intentKind,
      prevIntentKind: index > 0 ? session.turns[index - 1].intentKind : null,
      history: turnsToTranscript(session.turns.slice(0, index)),
      project: { fidelity, state: turn.start ?? null, recon: turn.recon ?? null },
      recordedReads: turn.observations.filter((o) => !isDecisionTool(o.tool)),
      observed: {
        ...observed,
        tools: turn.actions.map((a) => a.tool),
        ...(turn.reply ? { reply: turn.reply } : {}),
      },
      label: draftLabel(turn, observed),
    });
  });
  return tasks;
}
