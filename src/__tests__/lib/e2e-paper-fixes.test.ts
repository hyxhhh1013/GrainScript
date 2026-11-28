import { describe, it, expect } from "vitest";
import { finalizeAndEmitCitations } from "@/app/api/writing/pipeline/finalize";
import type { PreparedWritingContext } from "@/app/api/writing/types";
import { cleanMarkdownArtifacts } from "@/lib/utils";
import { stripDataClaimTags } from "@/lib/abstract-utils";
import { normalizeMathDelimiters } from "@/lib/math-delimiter";
import { formatKeywords } from "@/lib/paper-metadata";
import type { ProjectData } from "@/contracts/project";
import { checkRepeatCall, createRepeatTracker } from "@/lib/agent/core/safety";
import { fallbackTurnDecision } from "@/lib/agent/core/turn-decision";
import { buildFigureQaPolishNudge } from "@/lib/agent/figures/figure-qa";

describe("全流程实测 P0/P1 回归测试", () => {
  it("P0-1: finalizeAndEmitCitations 在项目已有参考文献时保留全局编号，不压缩成 1..K", () => {
    const existing = ["ref1", "ref2", "ref3", "ref4", "ref5", "ref6", "ref7", "ref8"];
    const referencesByIndex = [...existing, "new_unused", "new_used"];
    const prepared: PreparedWritingContext = {
      systemPrompt: "",
      resolvedSectionPrompt: "",
      contextText: "",
      refRangeHint: "",
      refMapping: Object.fromEntries(referencesByIndex.map((r, i) => [r, i + 1])),
      referencesByIndex,
      newSources: ["new_unused", "new_used"],
      evidenceSummary: "",
      globalReferenceInfo: "",
      refCount: referencesByIndex.length,
      dataClaimCount: 0,
      groundedRefIndices: [4, 7, 8, 10],
      existingReferenceCount: existing.length,
    };

    const emitted: unknown[] = [];
    const res = finalizeAndEmitCitations(
      "华北小麦研究[7]，烤烟试验[4]，东北黑土[8]，新文献[10]。",
      prepared,
      (e) => emitted.push(e),
    );

    // 既有文献 [7], [4], [8] 必须原位保留；新增被引用文献 [10] 顺延为 [9]（跳过未引用的 new_unused）
    expect(res.text).toBe("华北小麦研究[7]，烤烟试验[4]，东北黑土[8]，新文献[9]。");
    expect(res.references).toEqual([...existing, "new_used"]);
    expect(res.usedNewSources).toEqual(["new_used"]);
  });

  it("P1-5: cleanMarkdownArtifacts 保留中文破折号与连接号，不替换为逗号", () => {
    const input = "华北平原冬小麦—玉米轮作区的用量—响应关系介于 5 400–7 500 kg·hm⁻²。";
    expect(cleanMarkdownArtifacts(input)).toBe(input);
  });

  it("P1-5: normalizeMathDelimiters 不把农学处理代号 B20N180/B10N240/N180 误转成化学式", () => {
    const out = normalizeMathDelimiters("处理 B20N180、B10N240 与 N180 可降低 CO2 排放。");
    expect(out).toContain("B20N180");
    expect(out).toContain("B10N240");
    expect(out).toContain("N180");
    expect(out).not.toContain("B_{20}");
    expect(out).toContain("\\mathrm{CO_{2}}");
  });

  it("P1-6: stripDataClaimTags 与 cleanMarkdownArtifacts 彻底清理带 slug 的内部证据 ID", () => {
    const raw = "产量显著提升 [D-wheat_biochar_yield_csv-C36]，相关系数 r=0.99 D-wheat_biochar_yield_csv-C73$$D-wheat_biochar_yield_csv-C70。";
    expect(stripDataClaimTags(raw)).toBe("产量显著提升，相关系数 r=0.99。");
    expect(cleanMarkdownArtifacts(raw)).toBe("产量显著提升，相关系数 r=0.99。");
  });

  it("P2-11: 无关键词和研究方向时不硬编码热化学", () => {
    const proj = { id: "p1", title: "冬小麦研究", sections: {} } as unknown as ProjectData;
    const kw = formatKeywords(proj, "zh");
    expect(kw).not.toContain("热化学");
    expect(kw).not.toContain("AI辅助写作");
  });

  it("Agent-3: list_references 连续翻页调用超限会被防空转拦截", () => {
    const tracker = createRepeatTracker();
    expect(checkRepeatCall(tracker, "list_references", { offset: 0, limit: 20 }).allowed).toBe(true);
    expect(checkRepeatCall(tracker, "list_references", { offset: 20, limit: 20 }).allowed).toBe(true);
    expect(checkRepeatCall(tracker, "list_references", { offset: 40, limit: 20 }).allowed).toBe(true);
    const blocked = checkRepeatCall(tracker, "list_references", { offset: 60, limit: 20 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.warning).toContain("list_references");
  });

  it("Agent-4: 短指令「再优化一轮」「美化一下」走 open 决策而非 ask_user 反向禁画图", () => {
    const base = {
      phase: 4 as const,
      mode: "review" as const,
      hasOutline: true,
      hasBlueprint: true,
      hasData: false,
      refCount: 20,
      hasBody: true,
      decisions: [],
    };
    expect(fallbackTurnDecision({ ...base, goal: "再优化一轮" }).action).toBe("open");
    expect(fallbackTurnDecision({ ...base, goal: "/ 美化一下" }).action).toBe("open");
  });

  it("Agent-2: 可接受·建议精修的 nudge 明确要求停止自动循环重画", () => {
    const nudge = buildFigureQaPolishNudge("/api/charts/x.png");
    expect(nudge).toContain("停止继续自动重画");
  });
});
