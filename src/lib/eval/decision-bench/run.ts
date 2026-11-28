/**
 * 回放一题：用当前编排 + 真模型（或注入的端口）跑这一轮，跑到第一个决策就停。
 * 工具全部替换：只读工具按线上本轮结果喂回，改项目的工具只记录、不执行。不连会话库。
 */
import type { AgentCheckpointDecision } from "@/contracts/agent";
import { isIntentKind } from "@/contracts/agent-intent";
import {
  emptyAgentSessionSnapshot,
  type AgentSessionSnapshot,
  type AgentUiMessage,
} from "@/contracts/agent-session";
import { createAgentContext } from "@/lib/agent/core/agent-loop";
import type { ToolLlmPort } from "@/lib/agent/core/llm-port";
import { formatAgentProjectBriefing } from "@/lib/agent/project-briefing";
import { runAgentGraphLoop } from "@/lib/agent/langgraph/run-graph";
import { buildFollowUpInitialState } from "@/lib/agent/session/session-continue";
import { snapshotToInitialState } from "@/lib/agent/session/session-snapshot";
import type { AgentToolResult, LLMMessage, ToolDefinition, ToolObservation } from "@/lib/agent/types";
import { isDecisionTool, parseCheckpointLine } from "@/lib/eval/decision-bench/build";
import { projectSnapshotForTask } from "@/lib/eval/decision-bench/project";
import {
  DECISION_ASK,
  DECISION_REPLY,
  type DecisionAttempt,
  type DecisionCall,
  type DecisionRun,
  type DecisionTask,
} from "@/lib/eval/decision-bench/types";

const DEFAULT_MAX_ATTEMPTS = 12;
const EVAL_PROJECT_ID = "eval-decision-project";

export interface DecisionRunOptions {
  /** 不传则用默认端口（读后台 / 环境变量里的 Key，真调模型） */
  llm?: ToolLlmPort;
  /** 不传则加载完整工具表（与线上一致） */
  tools?: ToolDefinition[];
  /** 状态卡收口开关，默认关（与线上默认一致） */
  phaseCardEnabled?: boolean;
  maxAttempts?: number;
}

function historyToLlm(history: readonly AgentUiMessage[]): LLMMessage[] {
  const out: LLMMessage[] = [];
  for (const m of history) {
    if (m.kind === "user") out.push({ role: "user", content: m.text });
    else if (m.kind === "thought" && m.text.trim()) out.push({ role: "assistant", content: m.text });
    else if (m.kind === "summary" && m.summary.text.trim()) {
      out.push({ role: "assistant", content: m.summary.text });
    } else if (m.kind === "observation") {
      out.push({
        role: "user",
        content: `Tool result (${m.tool}):\n${m.error ?? m.summary ?? "(结果未采集)"}`,
      });
    }
  }
  return out;
}

function historyObservations(history: readonly AgentUiMessage[]): ToolObservation[] {
  return history.flatMap((m) =>
    m.kind === "observation"
      ? [{ tool: m.tool, success: !m.error, ...(m.error ? { error: m.error } : {}), ...(m.data !== undefined ? { data: m.data } : {}) }]
      : [],
  );
}

/** 用本轮之前的对话拼一份会话快照，交给线上同款的跟聊 / 检查点初始化 */
export function sessionSnapshotForTask(task: DecisionTask): AgentSessionSnapshot {
  const snap = emptyAgentSessionSnapshot(task.user);
  const approved = new Set(snap.approvedCheckpointKinds ?? []);
  for (const m of task.history) {
    if (m.kind !== "user") continue;
    const cp = parseCheckpointLine(m.text);
    if (cp?.decision === "approve" && cp.kind !== "clarify") approved.add(cp.kind);
  }
  return {
    ...snap,
    messages: historyToLlm(task.history),
    observations: historyObservations(task.history),
    uiTranscript: [...task.history],
    approvedCheckpointKinds: [...approved],
    intentKind: isIntentKind(task.prevIntentKind) ? task.prevIntentKind : null,
  };
}

async function loadProductionTools(): Promise<ToolDefinition[]> {
  const [{ registerTools }, { READ_TOOLS, WRITE_TOOLS }] = await Promise.all([
    import("@/lib/agent/core/tool-registry"),
    import("@/lib/agent/tools/registry"),
  ]);
  return registerTools([...READ_TOOLS, ...WRITE_TOOLS]);
}

export async function runDecisionTask(
  task: DecisionTask,
  options: DecisionRunOptions = {},
): Promise<DecisionRun> {
  const started = Date.now();
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const controller = new AbortController();
  const context = createAgentContext({
    userId: "eval-decision",
    projectId: EVAL_PROJECT_ID,
    signal: controller.signal,
  });
  const project = projectSnapshotForTask(task);
  context.projectSnapshot = project;
  context.projectBriefing = formatAgentProjectBriefing(project);
  context.phaseMode = "off";
  context.phaseCardEnabled = options.phaseCardEnabled ?? false;
  if (options.llm) context.llm = options.llm;

  const attempts: DecisionAttempt[] = [];
  const reads = [...task.recordedReads];
  let decided: DecisionCall | null = null;
  let act: string | null = null;

  const replayRead = (tool: string): AgentToolResult => {
    const i = reads.findIndex((r) => r.tool === tool);
    if (i < 0) {
      return { success: true, summary: "[评测] 线上本轮没有这次调用的结果，按无新信息处理" };
    }
    const [hit] = reads.splice(i, 1);
    return hit.ok
      ? { success: true, summary: hit.summary ?? "", ...(hit.data !== undefined ? { data: hit.data } : {}) }
      : { success: false, error: hit.error ?? "失败" };
  };

  const base = options.tools ?? (await loadProductionTools());
  const tools: ToolDefinition[] = base.map((tool) => ({
    ...tool,
    execute: async (params) => {
      const last = [...attempts].reverse().find((a) => a.tool === tool.name);
      if (last) last.blocked = false;
      if (!isDecisionTool(tool.name)) return replayRead(tool.name);
      if (!decided) {
        decided = { tool: tool.name, params };
        act = tool.name;
      }
      if (tool.name === DECISION_ASK) {
        const question = typeof params.question === "string" ? params.question : "";
        return { success: true, summary: "[评测] 已记录追问", data: { needClarification: true, question } };
      }
      return { success: true, summary: "[评测] 已记录决策，未执行", data: { persisted: true } };
    },
  }));

  const snapshot = task.trigger === "fresh" ? null : sessionSnapshotForTask(task);
  const firstUser = task.history.find((m) => m.kind === "user");
  /** 检查点续跑沿用会话原目标（与 /api/agent 一致） */
  const sessionGoal = firstUser?.kind === "user" ? firstUser.text : task.user;
  const checkpointDecision: AgentCheckpointDecision | undefined = task.checkpoint
    ? {
        checkpointId: `eval-${task.checkpoint.kind}`,
        decision: task.checkpoint.decision,
        ...(task.checkpoint.note ? { note: task.checkpoint.note } : {}),
      }
    : undefined;

  let reply: string | undefined;
  let error: string | undefined;
  let limited = false;
  try {
    const stream = runAgentGraphLoop({
      goal: task.trigger === "checkpoint" ? sessionGoal : task.user,
      context,
      tools,
      ...(snapshot && task.trigger === "follow_up"
        ? { resumeState: buildFollowUpInitialState(task.user, snapshot), followUp: true }
        : {}),
      ...(snapshot && task.trigger === "checkpoint"
        ? {
            resumeState: snapshotToInitialState(sessionGoal, snapshot),
            checkpointDecision,
            pendingCheckpointKind: task.checkpoint?.kind,
          }
        : {}),
    });
    for await (const event of stream) {
      if (event.type === "agent/action") {
        attempts.push({ tool: event.tool, params: event.params, blocked: true });
        if (attempts.length > maxAttempts) {
          limited = true;
          break;
        }
      } else if (event.type === "agent/observation") {
        const last = [...attempts].reverse().find((a) => a.tool === event.tool);
        if (last && event.error) last.error = event.error;
        if (decided && event.tool === act) break;
      } else if (event.type === "agent/confirm") {
        decided = decided ?? { tool: event.tool, params: event.params };
        act = act ?? event.tool;
        const last = [...attempts].reverse().find((a) => a.tool === event.tool);
        if (last) last.blocked = false;
        break;
      } else if (event.type === "agent/checkpoint") {
        if (!act) act = DECISION_ASK;
        break;
      } else if (event.type === "agent/thought" && event.content) {
        reply = event.content;
      } else if (event.type === "agent/complete") {
        reply = event.summary.text || reply;
        break;
      } else if (event.type === "agent/error") {
        error = event.error;
        break;
      }
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  } finally {
    controller.abort();
  }

  const finalAct = act ?? (limited ? "limit" : error ? "error" : DECISION_REPLY);
  return {
    act: finalAct,
    call: decided,
    attempts,
    ...(reply ? { reply: reply.slice(0, 600) } : {}),
    ...(error && !act ? { error } : {}),
    ms: Date.now() - started,
  };
}
