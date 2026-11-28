import { describe, expect, it } from "vitest";
import type { AgentProjectSnapshot } from "@/lib/agent/project-loader";
import {
  beginTurnState,
  finishTurnState,
  lastUserIndex,
  resolveTurnTrigger,
  summarizeProjectForTurn,
} from "@/lib/agent/core/turn-state";

const snap: AgentProjectSnapshot = {
  title: "蓝光对茶苗品质的影响",
  mode: "research",
  language: "zh",
  template: "sci",
  citationStyle: "gbt7714",
  researchDirection: "茶学",
  outline: "## 1 引言\n## 2 材料与方法",
  references: ["[1] a", "[2] b", "[3] c"],
  dataClaims: [
    { id: "c1", text: "410 nm 茶氨酸 2.31 mg/g" } as unknown as AgentProjectSnapshot["dataClaims"][number],
  ],
  currentPhase: 3,
  hasWritingBlueprint: true,
  hasArgumentBlueprint: false,
  hasPaperConfig: true,
  agentEntryMode: "data_ready",
  blueprintWritingOrder: ["材料与方法", "结果"],
  nextWriteHint: { sectionKey: "results", subsectionPath: "结果 > 茶氨酸" },
  sectionFills: [
    { key: "introduction", chars: 1200, preview: "正文不应进摘要", refNums: "1,2" },
    { key: "methods", chars: 0 },
  ],
  sectionBodies: { introduction: "全文" },
};

describe("turn state capture", () => {
  it("summarizes project state without section bodies", () => {
    const state = summarizeProjectForTurn(snap);
    expect(state).toMatchObject({
      mode: "research",
      entryMode: "data_ready",
      references: 3,
      dataClaims: 1,
      nextWrite: "结果 > 茶氨酸",
      sections: [
        { key: "introduction", chars: 1200, refNums: "1,2" },
        { key: "methods", chars: 0 },
      ],
    });
    expect(JSON.stringify(state)).not.toContain("正文不应进摘要");
    expect(JSON.stringify(state)).not.toContain("全文");
    expect(summarizeProjectForTurn(null)).toBeNull();
  });

  it("orders triggers by what the user actually did", () => {
    expect(resolveTurnTrigger({ checkpoint: true, confirm: false, followUp: true, resume: true }))
      .toBe("checkpoint");
    expect(resolveTurnTrigger({ checkpoint: false, confirm: true, followUp: false, resume: true }))
      .toBe("confirm");
    expect(resolveTurnTrigger({ checkpoint: false, confirm: false, followUp: true, resume: true }))
      .toBe("follow_up");
    expect(resolveTurnTrigger({ checkpoint: false, confirm: false, followUp: false, resume: true }))
      .toBe("resume");
    expect(resolveTurnTrigger({ checkpoint: false, confirm: false, followUp: false, resume: false }))
      .toBe("fresh");
  });

  it("points at the turn's user line and closes the latest turn", () => {
    const transcript = [
      { kind: "user" }, { kind: "action" }, { kind: "observation" }, { kind: "user" },
    ];
    expect(lastUserIndex(transcript)).toBe(3);

    let list = beginTurnState([], {
      at: 1, uiIndex: 0, trigger: "fresh", goal: "  请基于我上传的附件\n帮我处理 ", intentKind: "general",
      start: summarizeProjectForTurn(snap),
    });
    list = beginTurnState(list, {
      at: 2, uiIndex: 3, trigger: "follow_up", goal: "继续", intentKind: "draft", start: null,
    });
    list = finishTurnState(list, summarizeProjectForTurn(snap), "completed");
    list = finishTurnState(list, null, "interrupted");

    expect(list[0].goal).toBe("请基于我上传的附件 帮我处理");
    expect(list[0].end).toBeUndefined();
    expect(list[1]).toMatchObject({ uiIndex: 3, status: "interrupted", end: null });
  });
});
