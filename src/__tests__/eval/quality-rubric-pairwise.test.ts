import { describe, expect, it } from "vitest";
import {
  evaluateQualityPairwise,
  evaluateQualityRubric,
  formatPaperForRubricJudge,
  parseQualityPairwiseJson,
  parseQualityRubricJson,
} from "@/lib/quality-eval/llm-judge";
import { LIVE_WRITING_CASES } from "@/lib/quality-eval/live-cases";

describe("6-dim anchored Rubric & Pairwise A/B judge", () => {
  it("parses valid 6-dim rubric JSON and clamps 1-5 scores", () => {
    const raw = JSON.stringify({
      grounding_fidelity: { score: 5, comment: "严守数据声明，无参数脑补" },
      citation_relevance: { score: 4, comment: "引用贴合主题" },
      section_convention: { score: 3, comment: "结论略长" },
      argument_depth: { score: 4, comment: "对比清晰" },
      tone_restraint: { score: 5, comment: "交代了室内局限" },
      coherence_polish: { score: 6, comment: "超界应钳到 5" },
    });
    const parsed = parseQualityRubricJson(raw);
    expect(parsed.skipped).toBe(false);
    expect(parsed.dimensions).toHaveLength(6);
    expect(parsed.dimensions.find((d) => d.key === "coherence_polish")?.score).toBe(5);
    expect(parsed.meanScore).toBeCloseTo((5 + 4 + 3 + 4 + 5 + 5) / 6, 2);
  });

  it("includes constraintsNote, dataClaims, and >1200 chars body in rubric prompt", () => {
    const longBody = "生物炭热解测试。".repeat(300); // 2400 chars
    const prompt = formatPaperForRubricJudge({
      title: "测试论文",
      constraintsNote: "未提供仪器型号",
      dataClaims: [
        {
          id: "D1-C1",
          sourceId: "D1",
          sourceType: "data",
          type: "mean",
          text: "产率 46.8%",
          values: { T300: 46.8 },
          variables: ["产率"],
          tolerance: 0.05,
        },
      ],
      sections: [{ key: "results", title: "结果", content: longBody }],
      references: [{ index: 1, title: "Ref 1" }],
    });
    expect(prompt).toContain("未提供仪器型号");
    expect(prompt).toContain("D1-C1: 产率 46.8%");
    expect(prompt.length).toBeGreaterThan(2000);
  });

  it("maps Pairwise A/B correctly for both normal and swapped order", () => {
    const raw = JSON.stringify({
      overall: "B",
      summary: "B 稿无内部标签残留且更精炼",
      dimensions: {
        grounding_fidelity: { winner: "B", reason: "B 未脑补仪器尺寸" },
        citation_relevance: { winner: "tie", reason: "相近" },
        section_convention: { winner: "B", reason: "A 结论含大表" },
        argument_depth: { winner: "A", reason: "A 机理更细" },
        tone_restraint: { winner: "tie", reason: "均克制" },
        coherence_polish: { winner: "B", reason: "B 更紧凑" },
      },
    });
    const normal = parseQualityPairwiseJson(raw, false);
    expect(normal.overallWinner).toBe("candidate");
    expect(normal.dimensions.find((d) => d.key === "argument_depth")?.winner).toBe("baseline");

    const swapped = parseQualityPairwiseJson(raw, true);
    expect(swapped.overallWinner).toBe("baseline");
    expect(swapped.dimensions.find((d) => d.key === "argument_depth")?.winner).toBe("candidate");
  });

  it("gracefully skips when injected judge throws", async () => {
    const r = await evaluateQualityRubric(
      { sections: [], references: [] },
      async () => {
        throw new Error("timeout");
      },
    );
    expect(r.skipped).toBe(true);
    expect(r.skipReason).toContain("timeout");

    const p = await evaluateQualityPairwise(
      { title: "t", sectionLabel: "s", baselineDraft: "a", candidateDraft: "b" },
      async () => {
        throw new Error("no key");
      },
    );
    expect(p.skipped).toBe(true);
    expect(p.skipReason).toContain("no key");
  });

  it("registers 4 fixed live writing micro-cases covering research and review", () => {
    expect(LIVE_WRITING_CASES.length).toBe(4);
    expect(new Set(LIVE_WRITING_CASES.map((c) => c.id)).size).toBe(4);
    expect(LIVE_WRITING_CASES.some((c) => c.projectMode === "review")).toBe(true);
    expect(LIVE_WRITING_CASES.some((c) => c.sectionKey === "results")).toBe(true);
  });
});
