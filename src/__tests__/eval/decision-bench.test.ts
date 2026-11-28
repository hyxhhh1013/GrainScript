import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  default: {
    systemSetting: { findUnique: vi.fn() },
    agentSession: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/settings", () => ({ getSetting: async () => null }));

import type { AgentTurnProjectState } from "@/contracts/agent-session";
import type { ToolDefinition } from "@/lib/agent/types";
import { createFakeTools, createScriptedPort } from "@/lib/eval/agent-replay";
import {
  buildDecisionTasks,
  observedDecision,
  parseCheckpointLine,
} from "@/lib/eval/decision-bench/build";
import { gradeDecision, reportTask } from "@/lib/eval/decision-bench/grade";
import { projectSnapshotForTask } from "@/lib/eval/decision-bench/project";
import { runDecisionTask } from "@/lib/eval/decision-bench/run";
import type { DecisionRun, DecisionTask } from "@/lib/eval/decision-bench/types";
import { decisionMessage } from "@/lib/agent/core/checkpoints";
import type { HarvestSession, HarvestTurn } from "@/lib/eval/harvest/turns";

function turn(partial: Partial<HarvestTurn> & Pick<HarvestTurn, "turn" | "user">): HarvestTurn {
  return {
    uiIndex: partial.turn,
    userTurn: partial.turn,
    kind: "message",
    intentKind: null,
    actions: [],
    observations: [],
    signals: [],
    ...partial,
  };
}

function session(turns: HarvestTurn[]): HarvestSession {
  return {
    sessionId: "s1",
    userKey: "u",
    projectKey: "p",
    status: "completed",
    errorMessage: null,
    createdAt: "2026-11-10T00:00:00Z",
    updatedAt: "2026-11-10T01:00:00Z",
    intentKind: null,
    hasTurnStates: false,
    turns,
    toolTrace: [],
  };
}

const STATE: AgentTurnProjectState = {
  title: "蓝光对茶树幼苗的影响",
  mode: "research",
  language: "zh",
  entryMode: "data_ready",
  currentPhase: 4,
  hasPaperConfig: true,
  outlineChars: 1500,
  references: 12,
  dataClaims: 3,
  hasWritingBlueprint: true,
  hasArgumentBlueprint: false,
  blueprintWritingOrder: ["引言", "方法 > 2.1 材料"],
  nextWrite: "方法 > 2.1 材料",
  nextWriteKey: "methods",
  sections: [{ key: "introduction", chars: 900 }, { key: "methods", chars: 0 }],
  fingerprint: "f",
};

describe("decision bench: building tasks", () => {
  it("parses every checkpoint line the server writes", () => {
    for (const kind of ["outline_approve", "blueprint_approve", "config_confirm"] as const) {
      expect(parseCheckpointLine(decisionMessage(kind, "approve"))).toMatchObject({ kind, decision: "approve" });
    }
    expect(parseCheckpointLine(decisionMessage("blueprint_approve", "revise", "方法先写"))).toEqual({
      kind: "blueprint_approve",
      decision: "revise",
      note: "方法先写",
    });
    expect(parseCheckpointLine(decisionMessage("clarify", "approve", "要 410 nm 组"))).toEqual({
      kind: "clarify",
      decision: "approve",
      note: "要 410 nm 组",
    });
    expect(parseCheckpointLine("继续")).toBeNull();
  });

  it("one task per replayable user turn, history = earlier turns, drafts never copy a suspicious act", () => {
    const tasks = buildDecisionTasks(session([
      turn({
        turn: 0,
        user: "帮我写引言",
        observations: [{ tool: "inspect_project", ok: true, summary: "阶段 3 文献 12" }],
        actions: [{ tool: "inspect_project", params: {} }],
        reply: "先出大纲吗？",
        recon: { source: "reconstructed", writtenSections: [], approved: [] },
      }),
      turn({ turn: 1, user: "确认执行：import_reference", kind: "confirm" }),
      turn({
        turn: 2,
        user: "继续",
        signals: ["short_reply", "continue_no_progress"],
        actions: [{ tool: "read_section", params: { section: "introduction" } }],
        observations: [{ tool: "read_section", ok: true, summary: "引言 900 字" }],
        start: STATE,
      }),
    ]));
    expect(tasks.map((t) => [t.id, t.trigger, t.project.fidelity])).toEqual([
      ["s1#0", "fresh", "reconstructed"],
      ["s1#2", "follow_up", "recorded"],
    ]);
    const [first, cont] = tasks;
    expect(first.label).toMatchObject({ status: "draft", expectAct: ["reply"] });
    expect(cont.history.filter((m) => m.kind === "user")).toHaveLength(2);
    expect(cont.recordedReads.map((r) => r.tool)).toEqual(["read_section"]);
    expect(cont.label.expectAct).toEqual([]);
    expect(cont.label.draftReason).toContain("continue_no_progress");
  });

  it("observed decision is the first successful project-changing tool", () => {
    expect(observedDecision(turn({
      turn: 0,
      user: "写方法",
      actions: [
        { tool: "write_section", params: { section: "methods", bullets: "[]" } },
        { tool: "write_section", params: { section: "methods", bullets: "[\"a\"]" } },
      ],
      observations: [
        { tool: "write_section", ok: false, error: "bullets 无效" },
        { tool: "write_section", ok: true },
      ],
    })).act).toBe("write_section");
  });

  it("project placeholders keep the lengths and counts gates look at", () => {
    const task = buildDecisionTasks(session([turn({ turn: 0, user: "继续", start: STATE })]))[0];
    const snap = projectSnapshotForTask(task);
    expect(snap?.outline).toHaveLength(1500);
    expect(snap?.references).toHaveLength(12);
    expect(snap?.dataClaims).toHaveLength(3);
    expect(snap?.nextWriteHint).toEqual({ sectionKey: "methods", subsectionPath: "方法 > 2.1 材料" });
    expect(snap?.agentEntryMode).toBe("data_ready");
  });
});

describe("decision bench: grading", () => {
  const run = (partial: Partial<DecisionRun>): DecisionRun => ({
    act: "write_section",
    call: { tool: "write_section", params: { section: "methods", subsectionTitle: "2.1 材料" } },
    attempts: [
      { tool: "inspect_project", params: {}, blocked: false },
      { tool: "write_section", params: {}, blocked: false },
    ],
    ms: 1,
    ...partial,
  });

  it("checks act, forbidden tools, reads before acting and params", () => {
    const label = {
      status: "labeled" as const,
      expectAct: ["write_section"],
      mustNot: ["generate_outline"],
      readFirst: ["inspect_project"],
      paramEquals: { section: "methods" },
      paramIncludes: { subsectionTitle: "2.1" },
    };
    expect(gradeDecision(label, run({}))).toEqual({ pass: true, failures: [] });
    const bad = gradeDecision(label, run({
      act: "generate_outline",
      call: { tool: "generate_outline", params: {} },
      attempts: [{ tool: "generate_outline", params: {}, blocked: false }],
    }));
    expect(bad.pass).toBe(false);
    expect(bad.failures).toHaveLength(5);
  });

  it("pass^k needs every run to pass", () => {
    const task = { id: "t", label: { status: "labeled", expectAct: ["write_section"] }, observed: { act: "reply" } } as DecisionTask;
    const report = reportTask(task, [run({}), run({ act: "reply", call: null })]);
    expect(report).toMatchObject({ pass: false, passAny: true });
  });
});

describe("decision bench: replay runner", () => {
  const tool = (name: string, safety: ToolDefinition["safety"]): ToolDefinition => ({
    name,
    description: name,
    parameters: { type: "object", properties: {}, required: [] },
    safety,
    execute: async () => ({ success: true, summary: "real" }),
  });

  it("feeds recorded reads back and stops at the first project-changing call", async () => {
    const task = buildDecisionTasks(session([
      turn({ turn: 0, user: "写引言", reply: "好" }),
      turn({
        turn: 1,
        user: "继续写方法",
        observations: [{ tool: "inspect_project", ok: true, summary: "线上实录：方法未写" }],
        start: STATE,
      }),
    ]))[1];
    const seen: string[] = [];
    const port = createScriptedPort((req) => {
      if (req.provider === "zhipu") {
        return { content: '{"action":"write_section","constraints":[],"stopAfter":true}', toolCalls: [], finishReason: "stop" };
      }
      const last = req.messages.at(-1)?.content ?? "";
      seen.push(last);
      if (!last.includes("线上实录")) {
        return { content: null, toolCalls: [{ id: "c1", name: "inspect_project", args: {} }], finishReason: "tool_calls" };
      }
      return {
        content: null,
        toolCalls: [{ id: "c2", name: "write_section", args: { section: "methods" } }],
        finishReason: "tool_calls",
      };
    });
    const result = await runDecisionTask(task, {
      llm: port,
      tools: createFakeTools([tool("inspect_project", "read"), tool("write_section", "write")]),
    });
    expect(result.act).toBe("write_section");
    expect(result.call?.params).toMatchObject({ section: "methods" });
    expect(result.attempts.map((a) => a.tool)).toEqual(["inspect_project", "write_section"]);
    expect(seen.some((m) => m.includes("线上实录：方法未写"))).toBe(true);
  });
});
