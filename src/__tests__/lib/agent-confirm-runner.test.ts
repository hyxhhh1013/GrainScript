import { describe, expect, it } from "vitest";
import type { AgentSSEEvent } from "@/contracts/agent";
import { runApprovedConfirmTool } from "@/lib/agent/langgraph/confirm-runner";
import { LiveEventQueue } from "@/lib/agent/langgraph/run-graph";
import type { AgentContext, ToolDefinition } from "@/lib/agent/types";
import { seedUiTranscript } from "@/lib/agent/ui-transcript";

function makeCtx(): AgentContext {
  return {
    userId: "u1",
    projectId: undefined,
    signal: new AbortController().signal,
    budget: { maxIterations: 32, currentIteration: 0, maxToolCalls: 64, toolCallCount: 0 },
  };
}

describe("runApprovedConfirmTool", () => {
  it("executes approved tool, drains live progress events, strips importItems from displayParams, and appends toolTrace", async () => {
    const liveQueue = new LiveEventQueue();
    const ctx = makeCtx();
    ctx.emitLiveEvent = (e) => liveQueue.push(e);

    const importTool: ToolDefinition = {
      name: "import_reference",
      description: "导入文献",
      parameters: { type: "object", properties: {}, required: [] },
      safety: "write",
      requiresConfirmation: true,
      execute: async (params, agentCtx) => {
        agentCtx.emitLiveEvent?.({
          type: "agent/progress",
          label: "正在导入文献 1/2",
          stage: "importing",
          done: 1,
          total: 2,
        });
        await new Promise((resolve) => setTimeout(resolve, 5));
        return {
          success: true,
          summary: `成功导入 ${(params.selectedIndices as number[])?.length ?? 0} 篇`,
          data: { imported: 2 },
        };
      },
    };

    const gen = runApprovedConfirmTool({
      confirmDecision: {
        tool: "import_reference",
        params: { query: "biochar" },
        approved: true,
        selectedIndices: [0, 1],
      },
      pendingConfirmFromDb: {
        tool: "import_reference",
        params: {
          query: "biochar",
          importItems: [{ title: "A" }, { title: "B" }],
        },
        message: "确认导入",
      },
      sessionId: "sess-1",
      tools: [importTool],
      context: ctx,
      liveQueue,
      initialState: {
        goal: "导入文献",
        intentKind: "literature",
        toolCallCount: 0,
        toolSummaries: [],
        observations: [],
        messages: [],
        toolTrace: [],
      },
      uiTranscript: seedUiTranscript("导入文献"),
    });

    const events: AgentSSEEvent[] = [];
    let next = await gen.next();
    while (!next.done) {
      events.push(next.value);
      next = await gen.next();
    }
    const outcome = next.value;

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.initialState.toolCallCount).toBe(1);
      expect(outcome.initialState.toolSummaries).toEqual(["[import_reference] 成功导入 2 篇"]);
      expect(outcome.initialState.toolTrace).toHaveLength(1);
      expect(outcome.initialState.toolTrace?.[0]).toMatchObject({
        tool: "import_reference",
        ok: true,
        intentKind: "literature",
        via: "ok",
      });
    }

    const actionEv = events.find((e) => e.type === "agent/action");
    expect(actionEv).toBeDefined();
    if (actionEv?.type === "agent/action") {
      expect(actionEv.params).not.toHaveProperty("importItems");
      expect(actionEv.params.selectedIndices).toEqual([0, 1]);
    }
    expect(events.some((e) => e.type === "agent/progress")).toBe(true);
    expect(events.some((e) => e.type === "agent/observation")).toBe(true);
  });

  it("returns ok:false and yields error when pendingConfirm does not match", async () => {
    const liveQueue = new LiveEventQueue();
    const gen = runApprovedConfirmTool({
      confirmDecision: {
        tool: "import_reference",
        params: {},
        approved: true,
      },
      pendingConfirmFromDb: {
        tool: "remove_figure",
        params: {},
        message: "删除图片",
      },
      sessionId: "sess-2",
      tools: [],
      context: makeCtx(),
      liveQueue,
      initialState: {},
      uiTranscript: [],
    });

    const events: AgentSSEEvent[] = [];
    let next = await gen.next();
    while (!next.done) {
      events.push(next.value);
      next = await gen.next();
    }
    expect(next.value.ok).toBe(false);
    expect(events.some((e) => e.type === "agent/error")).toBe(true);
  });
});
