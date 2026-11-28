import { describe, expect, it } from "vitest";
import type { AgentTurnProjectState } from "@/contracts/agent-session";
import { anonKey, harvestSession } from "@/lib/eval/harvest/turns";

function state(fingerprint: string): AgentTurnProjectState {
  return {
    title: "t", mode: "review", entryMode: "full", currentPhase: 4, hasPaperConfig: true,
    outlineChars: 100, references: 5, dataClaims: 0, hasWritingBlueprint: true,
    hasArgumentBlueprint: false, sections: [], fingerprint,
  };
}

const baseRow = {
  id: "cmsession0001",
  userId: "user-real-id",
  projectId: "project-real-id",
  goal: "写综述",
  errorMessage: null,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T01:00:00.000Z",
};

describe("harvest turns", () => {
  it("splits by user line, hashes ids and flags stalled 继续", () => {
    const session = harvestSession({
      ...baseRow,
      status: "interrupted",
      snapshot: {
        version: 1,
        messages: [],
        intentKind: "draft",
        uiTranscript: [
          { kind: "user", text: "帮我写引言" },
          { kind: "action", tool: "write_section", params: { section: "introduction", context: "x".repeat(5000), bullets: "y".repeat(5000) } },
          { kind: "observation", tool: "write_section", summary: "已写入", sectionKey: "introduction" },
          { kind: "thought", text: "引言写好了，下一步写正文吗？" },
          { kind: "user", text: "继续" },
          { kind: "action", tool: "read_section", params: { section: "introduction", offset: 0 } },
          { kind: "observation", tool: "read_section", summary: "读到 1200 字" },
          { kind: "action", tool: "write_section", params: { section: "literature_body" } },
          { kind: "observation", tool: "write_section", error: "sectionSpec 不是合法 JSON" },
          { kind: "user", text: "怎么又没写" },
          { kind: "user", text: "【检查点】用户已批准写作蓝图。" },
        ],
      },
    });

    expect(session.userKey).toBe(anonKey("user-real-id"));
    expect(JSON.stringify(session)).not.toContain("user-real-id");
    expect(JSON.stringify(session)).not.toContain("project-real-id");
    expect(session.hasTurnStates).toBe(false);
    expect(session.turns.map((t) => t.kind)).toEqual(["message", "message", "message", "checkpoint"]);

    const [first, second, third, last] = session.turns;
    expect(first.reply).toBe("引言写好了，下一步写正文吗？");
    expect(String(first.actions[0].params.context)).toContain("(5000 chars)");
    expect(String(first.actions[0].params.bullets)).toHaveLength(5000);
    expect(first.userTurn).toBe(0);
    expect(first.signals).toEqual([]);

    expect(second.signals).toEqual(
      expect.arrayContaining(["short_reply", "tool_error", "continue_no_progress", "user_correction_next"]),
    );
    expect(third.signals).toEqual([]);
    expect(last.signals).toContain("session_interrupted");
  });

  it("attaches feedback by user turn and ranks down-votes first", () => {
    const session = harvestSession({
      ...baseRow,
      status: "completed",
      snapshot: {
        version: 1,
        messages: [],
        uiTranscript: [
          { kind: "user", text: "帮我看看项目" },
          { kind: "action", tool: "inspect_project", params: {} },
          { kind: "observation", tool: "inspect_project", summary: "项目「茶」阶段 3（大纲）；空白节 4；文献 12；结果章无 dataClaims。" },
          { kind: "thought", text: "建议先生成大纲" },
          { kind: "user", text: "【检查点】用户已批准大纲。若还没有写作蓝图，先 generate_writing_blueprint" },
          { kind: "action", tool: "write_section", params: { section: "introduction" } },
          { kind: "observation", tool: "write_section", summary: "已写入", sectionKey: "introduction" },
          { kind: "summary", summary: { text: "引言写好了", toolCallCount: 1, keyFindings: [] } },
          { kind: "user", text: "写结果" },
        ],
      },
    }, [
      { userTurn: 1, rating: "down", tags: ["not_followed"], comment: "我没让写引言" },
      { userTurn: 0, rating: "up", tags: [] },
    ]);

    const [first, second, third] = session.turns;
    expect(first.feedback?.rating).toBe("up");
    expect(first.signals).toContain("user_up");
    expect(second.feedback?.comment).toBe("我没让写引言");
    expect(second.signals[0]).toBe("user_down");

    expect(first.recon).toMatchObject({ writtenSections: [], approved: [] });
    expect(second.recon).toMatchObject({ phase: 3, references: 12, claims: "none" });
    expect(second.recon?.lastInspect?.turnsAgo).toBe(1);
    expect(third.recon).toMatchObject({ approved: ["outline"], writtenSections: ["introduction"] });
  });

  it("uses recorded turn states for trigger and progress", () => {
    const session = harvestSession({
      ...baseRow,
      status: "completed",
      snapshot: {
        version: 1,
        messages: [],
        uiTranscript: [
          { kind: "user", text: "继续" },
          { kind: "action", tool: "read_section", params: { section: "introduction" } },
          { kind: "observation", tool: "read_section", summary: "ok" },
          { kind: "user", text: "继续" },
          { kind: "action", tool: "refine_content", params: { section: "introduction" } },
          { kind: "observation", tool: "refine_content", summary: "ok" },
        ],
        turnStates: [
          { at: 1, uiIndex: 0, trigger: "follow_up", goal: "继续", intentKind: "draft",
            start: state("a"), end: state("a") },
          { at: 2, uiIndex: 3, trigger: "follow_up", goal: "继续", intentKind: "draft",
            start: state("a"), end: state("a") },
        ],
      },
    });

    expect(session.hasTurnStates).toBe(true);
    expect(session.turns[0].kind).toBe("follow_up");
    expect(session.turns[0].start?.fingerprint).toBe("a");
    expect(session.turns[0].signals).toEqual(
      expect.arrayContaining(["short_reply", "continue_no_progress"]),
    );
    // 有状态时以项目指纹为准：调了写工具但项目没变，仍算没推进
    expect(session.turns[1].signals).toContain("continue_no_progress");
  });
});
