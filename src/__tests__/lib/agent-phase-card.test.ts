import { describe, expect, it, vi } from "vitest";
import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import type { AgentPhaseState } from "@/contracts/agent-phase";
import { createAntispamTracker } from "@/lib/agent/core/antispam";
import {
  applySteer,
  buildPhaseStateCard,
  emitSteer,
  PHASE_CARD_PREFIX,
  stripSteerFromLlmView,
} from "@/lib/agent/core/phase-card";
import { createRepeatTracker } from "@/lib/agent/core/safety";
import { agentNode, planNode } from "@/lib/agent/langgraph/nodes";
import type { AgentGraphRuntime } from "@/lib/agent/langgraph/runtime";
import type { AgentGraphStateType } from "@/lib/agent/langgraph/state";
import type { AgentContext, LLMMessage } from "@/lib/agent/types";

vi.mock("@/lib/settings", () => ({ getSetting: async () => null }));

const draftPhase: AgentPhaseState = {
  phase: "draft",
  packPhase: 4,
  nextAction: "写「引言」并保存到当前项目",
  doneWhen: "用户点名的那一节写回且质检结论已出，然后停下问下一节",
};

function makeCtx(extra: Partial<AgentContext> = {}): AgentContext {
  return {
    userId: "u1",
    projectId: "p1",
    signal: new AbortController().signal,
    budget: { maxIterations: 32, currentIteration: 0, maxToolCalls: 64, toolCallCount: 0 },
    projectBriefing: "【项目简报】测试",
    projectSnapshot: {
      title: "t",
      mode: "research",
      language: "zh",
      template: "sci",
      citationStyle: "gbt7714",
      researchDirection: "",
      outline: "x".repeat(40),
      references: [],
      dataClaims: [],
      currentPhase: 4,
      hasWritingBlueprint: true,
      hasArgumentBlueprint: true,
      sectionFills: [{ key: "introduction", chars: 0 }],
      hasPaperConfig: true,
    },
    phaseState: draftPhase,
    ...extra,
  };
}

function baseState(overrides: Partial<AgentGraphStateType> = {}): AgentGraphStateType {
  return {
    goal: "看看项目现在卡在哪",
    plan: null,
    messages: [
      {
        role: "user",
        content: "看看项目现在卡在哪\n\n【系统】本轮是诊断任务：必须先调用 inspect_project",
      },
      { role: "user", content: "【本轮任务】只做这一件事，做完停下。\n先问用户下一步。" },
      { role: "user", content: "【系统】计划尚有未完成子任务。只推进当前这一步。" },
    ],
    iteration: 0,
    toolCallCount: 0,
    planContinueCount: 0,
    reflectCount: 0,
    finalThought: null,
    toolSummaries: [],
    observations: [],
    pendingToolCalls: [],
    finished: false,
    error: null,
    events: [],
    awaitingCheckpoint: null,
    awaitingConfirm: null,
    grantedConfirm: null,
    intentKind: "diagnose",
    intentObsOffset: 0,
    approvedCheckpointKinds: [],
    toolTrace: [],
    restrictToolsOnce: null,
    turnSignals: [],
    ...overrides,
  };
}

describe("phase card helpers", () => {
  it("renders a short replacement card", () => {
    const card = buildPhaseStateCard({
      phaseState: draftPhase,
      intentKind: "draft",
      turnTask: "【本轮任务】只做这一件事，做完停下。\n写一节：introduction。",
      turnSignals: [
        { code: "plan_continue", text: "【系统】计划尚有未完成子任务。", at: 1 },
      ],
    });
    expect(card?.role).toBe("user");
    expect(card?.content).toContain(PHASE_CARD_PREFIX);
    expect(card?.content).toContain("阶段：起草");
    expect(card?.content).not.toContain("下一步：");
    expect(card?.content).not.toContain("本阶段不要");
    expect(card?.content).toContain("本轮任务：写一节：introduction。");
    expect(card?.content).toContain("本轮提示：");
    expect(card?.content.length).toBeLessThanOrEqual(600);
  });

  it("shows the next step only when this turn has no task", () => {
    const card = buildPhaseStateCard({
      phaseState: draftPhase,
      intentKind: "draft",
    });
    expect(card?.content).toContain("下一步：写「引言」");
    expect(card?.content).not.toContain("本阶段不要");
  });

  it("strips stacked steer from LLM view but keeps the user goal", () => {
    const viewed = stripSteerFromLlmView([
      { role: "user", content: "看看项目\n\n【系统】本轮是诊断任务" },
      { role: "user", content: "【本轮任务】只做这一件事" },
      { role: "user", content: "【系统】计划尚有未完成" },
      { role: "user", content: "System: 上一张图质量未过线" },
      { role: "user", content: "Tool result (inspect_project):\nok" },
      { role: "assistant", content: "先看项目" },
    ]);
    expect(viewed).toEqual([
      { role: "user", content: "看看项目" },
      { role: "user", content: "Tool result (inspect_project):\nok" },
      { role: "assistant", content: "先看项目" },
    ]);
  });

  it("emitSteer writes messages when off and signals when on", () => {
    const off = emitSteer({ enabled: false, code: "plan_continue", text: "【系统】继续" });
    expect(off.message?.content).toContain("【系统】继续");
    expect(off.signal).toBeNull();

    const on = emitSteer({ enabled: true, code: "plan_continue", text: "【系统】继续" });
    expect(on.message).toBeNull();
    expect(on.signal?.code).toBe("plan_continue");

    const msgs: LLMMessage[] = [];
    const signals = applySteer(true, [], msgs, "figure_regen", "System: 须 replace");
    expect(msgs).toEqual([]);
    expect(signals).toHaveLength(1);
  });
});

describe("agentNode / planNode phase card", () => {
  it("injects one state card into LLM messages and not into graph messages", async () => {
    const ctx = makeCtx({
      phaseCardEnabled: true,
      lastTurnTaskText: "【本轮任务】只做这一件事，做完停下。\n先看卡点。",
      llm: {
        complete: async () => ({
          content: "先看项目缺口。",
          toolCalls: [],
          finishReason: "stop",
        }),
        stream: async (req, onDelta) => {
          onDelta?.("先看项目缺口。");
          return {
            content: "先看项目缺口。",
            toolCalls: [],
            finishReason: "stop",
          };
        },
      },
    });
    const runtime: AgentGraphRuntime = {
      agentContext: ctx,
      tools: [],
      repeatTracker: createRepeatTracker(),
      antispamTracker: createAntispamTracker(ctx.projectSnapshot),
      emitLiveEvent: () => {},
    };
    const config = { configurable: { agentRuntime: runtime } } as unknown as LangGraphRunnableConfig;
    const out = await agentNode(baseState(), config);

    const llm = ctx.lastLlmMessages ?? [];
    const cards = llm.filter((m) => m.content.startsWith(PHASE_CARD_PREFIX));
    expect(cards).toHaveLength(1);
    expect(llm.some((m) => m.content.startsWith("【本轮任务】"))).toBe(false);
    expect(llm.some((m) => m.content.startsWith("【系统】"))).toBe(false);
    expect(llm.some((m) => m.content.includes("看看项目现在卡在哪"))).toBe(true);
    expect(out.messages?.some((m) => m.content.startsWith(PHASE_CARD_PREFIX))).toBeFalsy();
  });

  it("keeps stacked steer in LLM messages when the flag is off", async () => {
    const ctx = makeCtx({
      phaseCardEnabled: false,
      llm: {
        complete: async () => ({
          content: "先看项目缺口。",
          toolCalls: [],
          finishReason: "stop",
        }),
        stream: async () => ({
          content: "先看项目缺口。",
          toolCalls: [],
          finishReason: "stop",
        }),
      },
    });
    const runtime: AgentGraphRuntime = {
      agentContext: ctx,
      tools: [],
      repeatTracker: createRepeatTracker(),
      antispamTracker: createAntispamTracker(ctx.projectSnapshot),
      emitLiveEvent: () => {},
    };
    const config = { configurable: { agentRuntime: runtime } } as unknown as LangGraphRunnableConfig;
    await agentNode(baseState(), config);
    const llm = ctx.lastLlmMessages ?? [];
    expect(llm.some((m) => m.content.startsWith(PHASE_CARD_PREFIX))).toBe(false);
    expect(llm.some((m) => m.content.startsWith("【本轮任务】"))).toBe(true);
    expect(llm.some((m) => m.content.includes("【系统】计划尚有未完成"))).toBe(true);
  });

  it("planNode does not append 【本轮任务】 when the card is on", async () => {
    const ctx = makeCtx({
      phaseCardEnabled: true,
      llm: {
        complete: async () => ({
          content: '{"action":"ask_user","constraints":[],"stopAfter":true,"note":"先看卡点"}',
          toolCalls: [],
          finishReason: "stop",
        }),
        stream: async () => ({
          content: '{"action":"ask_user","constraints":[],"stopAfter":true,"note":"先看卡点"}',
          toolCalls: [],
          finishReason: "stop",
        }),
      },
    });
    const runtime: AgentGraphRuntime = {
      agentContext: ctx,
      tools: [],
      repeatTracker: createRepeatTracker(),
      antispamTracker: createAntispamTracker(ctx.projectSnapshot),
      emitLiveEvent: () => {},
    };
    const config = { configurable: { agentRuntime: runtime } } as unknown as LangGraphRunnableConfig;
    const out = await planNode(baseState({ messages: [] }), config);
    expect(out.messages ?? []).toEqual([]);
    expect(ctx.lastTurnTaskText).toContain("【本轮任务】");
  });
});
