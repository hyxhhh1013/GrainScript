import type { AgentSSEEvent } from "@/contracts/agent";
import type { AgentSessionSnapshot } from "@/contracts/agent-session";
import { emptyAgentSessionSnapshot } from "@/contracts/agent-session";
import type { ToolLlmPort, ToolLlmRequest } from "@/lib/agent/core/llm-port";
import { createAgentContext } from "@/lib/agent/core/agent-loop";
import { runAgentGraphLoop } from "@/lib/agent/langgraph/run-graph";
import type {
  AgentContext,
  AgentToolResult,
  LLMWithToolsResponse,
  ToolDefinition,
} from "@/lib/agent/types";
import type { AgentCase } from "@/lib/eval/agent-cases/types";

export function createScriptedPort(
  steps: LLMWithToolsResponse[] | ((req: ToolLlmRequest, i: number) => LLMWithToolsResponse),
): ToolLlmPort & { calls: ToolLlmRequest[] } {
  const calls: ToolLlmRequest[] = [];
  let index = 0;
  const next = (req: ToolLlmRequest): LLMWithToolsResponse => {
    calls.push(req);
    if (typeof steps === "function") {
      const current = index;
      index += 1;
      return steps(req, current);
    }
    if (index >= steps.length) {
      throw new Error(`期望第 ${index + 1} 次调用，但脚本只有 ${steps.length} 步`);
    }
    const step = steps[index];
    index += 1;
    return step;
  };
  return {
    calls,
    complete: async (req) => next(req),
    stream: async (req, onDelta) => {
      const response = next(req);
      if (response.content && onDelta) onDelta(response.content);
      return response;
    },
  };
}

export function createFakeTools(
  catalog: ToolDefinition[],
  results?: Record<string, AgentToolResult>,
): ToolDefinition[] {
  return catalog.map((tool) => ({
    ...tool,
    execute: async () =>
      results?.[tool.name] ?? {
        success: true,
        summary: `[fake] ${tool.name}`,
        data: { fake: true },
      },
  }));
}

export interface ReplayResult {
  events: AgentSSEEvent[];
  toolSeq: string[];
  checkpoints: string[];
  confirms: string[];
  finalStatus: string | null;
  digestTaskCardCount: number;
  lastDigest: AgentContext["lastTurnDigest"];
  snapshot: AgentSessionSnapshot;
}

function toolSeqFromEvents(events: AgentSSEEvent[]): string[] {
  const seq: string[] = [];
  for (const event of events) {
    if (event.type === "agent/action") seq.push(event.tool);
  }
  return seq;
}

export async function runReplayCase(c: AgentCase): Promise<ReplayResult> {
  const controller = new AbortController();
  const context = createAgentContext({
    userId: "replay",
    signal: controller.signal,
  });
  context.projectBriefing = c.seed.briefing;
  context.projectSnapshot = c.seed.snapshot;
  context.phaseMode = "off";
  if (c.phaseCardEnabled) context.phaseCardEnabled = true;
  const port = createScriptedPort(c.script);
  context.llm = port;

  const events: AgentSSEEvent[] = [];
  for (const [i, turn] of c.turns.entries()) {
    for await (const event of runAgentGraphLoop({
      goal: turn.goal,
      context,
      tools: c.tools,
      followUp: i > 0 || turn.followUp,
      checkpointDecision: turn.checkpointDecision,
      confirmDecision: turn.confirmDecision,
      llm: port,
    })) {
      events.push(event);
    }
  }

  const statuses = events
    .filter((event) => event.type === "agent/status")
    .map((event) => event.status);
  const snapshot = emptyAgentSessionSnapshot(c.turns[0]?.goal ?? "");
  snapshot.turnDigest = context.lastTurnDigest ? [context.lastTurnDigest] : [];

  return {
    events,
    toolSeq: toolSeqFromEvents(events),
    checkpoints: events
      .filter((event) => event.type === "agent/checkpoint")
      .map((event) => event.checkpoint.kind),
    confirms: events
      .filter((event) => event.type === "agent/confirm")
      .map((event) => event.tool),
    finalStatus: statuses.at(-1) ?? null,
    digestTaskCardCount: context.lastTurnDigest?.taskCardCount ?? 0,
    lastDigest: context.lastTurnDigest,
    snapshot,
  };
}
