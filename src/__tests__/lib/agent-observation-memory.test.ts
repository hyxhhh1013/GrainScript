import { describe, expect, it } from "vitest";
import { formatToolObservationForLlm } from "@/lib/agent/session/observation-memory";

describe("formatToolObservationForLlm", () => {
  it("keeps search hit excerpts for later reasoning", () => {
    const text = formatToolObservationForLlm("search_knowledge", {
      success: true,
      summary: "命中 2 条",
      data: {
        hits: [
          { citation: "Smith 2020", excerpt: "biochar increased yield by 12%" },
          { citation: "Li 2021", excerpt: "salt stress mitigation via carbon" },
        ],
      },
    });
    expect(text).toContain("【证据摘录】");
    expect(text).toContain("biochar increased yield");
    expect(text).toContain("Smith 2020");
  });

  it("lists external search titles in full instead of one clipped title", () => {
    const text = formatToolObservationForLlm("search_external", {
      success: true,
      summary: "外部检索返回 2 篇",
      data: {
        items: [
          { title: "Cadmium Immobilization in the Rice-Paddy Soil with Biochar Additive", year: 2022, why: "稻田镉钝化" },
          { title: "Five-year field experiment on biochar and heavy metals", year: 2016, why: "五年田间" },
        ],
      },
    });
    expect(text).toContain("Cadmium Immobilization in the Rice-Paddy Soil with Biochar Additive");
    expect(text).toContain("（2022）");
    expect(text).toContain("Five-year field experiment on biochar and heavy metals");
  });

  it("puts the next attachment offset ahead of a long page", () => {
    const page = "A".repeat(8000);
    const text = formatToolObservationForLlm("read_attachment", {
      success: true,
      summary: "已读取 report.docx（8000–16000/17650）。下一页用 offset=16000",
      data: {
        text: page,
        offset: 8000,
        hasMore: true,
        nextOffset: 16000,
        totalChars: 17650,
      },
    });
    expect(text.indexOf("下一页 offset=16000")).toBeGreaterThan(-1);
    expect(text.indexOf("下一页 offset=16000")).toBeLessThan(text.indexOf(page.slice(0, 20)));
    expect(text).toContain("窗口=8000+8000/17650");
    expect(text.startsWith("Tool result (read_attachment):")).toBe(true);
  });

  it("formats failures without inventing evidence", () => {
    const text = formatToolObservationForLlm("write_section", {
      success: false,
      error: "需要大纲",
    });
    expect(text).toContain("失败");
    expect(text).toContain("需要大纲");
    expect(text).not.toContain("【证据摘录】");
  });
});

describe("formatToolObservationForLlm — write 工具 evidence", () => {
  it("write_section 结果包含正文与元数据（不再只截断 JSON）", () => {
    const draft = "引言正文".repeat(100); // 300 字
    const out = formatToolObservationForLlm("write_section", {
      success: true,
      summary: "已生成并写回 introduction（300 字）",
      data: {
        section: "introduction",
        draft,
        charCount: 300,
        newReferences: [],
        pipelineMode: "full",
        verification: "核查通过",
        issueCount: 0,
        citationWarnings: 0,
        persisted: { sectionKey: "introduction", referencesAdded: 0 },
      },
    });
    expect(out).toContain("target=introduction");
    expect(out).toContain("字数≈300");
    expect(out).toContain("mode=full");
    expect(out).toContain("persisted=true");
    expect(out).toContain(draft);
  });

  it("refine_content 结果含 draft", () => {
    const out = formatToolObservationForLlm("refine_content", {
      success: true,
      summary: "已润色",
      data: { section: "methods", draft: "方法正文", charCount: 4, persisted: null },
    });
    expect(out).toContain("方法正文");
    expect(out).toContain("persisted=false");
  });

  it("write_bilingual_abstract 结果含双语摘要正文", () => {
    const out = formatToolObservationForLlm("write_bilingual_abstract", {
      success: true,
      summary: "已生成并写回双语摘要（中文约 5 字）",
      data: {
        section: "abstract",
        zhChars: 5,
        enChars: 6,
        persisted: true,
        draft: "中文摘要：\n摘要正文\n\n英文摘要：\nAbstract text",
      },
    });
    expect(out).toContain("target=abstract");
    expect(out).toContain("摘要正文");
    expect(out).toContain("Abstract text");
  });

  it("长正文截断到 7500 而非 2800", () => {
    const draft = "长".repeat(9000); // 9000 字
    const out = formatToolObservationForLlm("write_section", {
      success: true,
      summary: "已生成长正文",
      data: { section: "results", draft, charCount: 9000, persisted: true },
    });
    // 证据区包含 meta 行 + 换行 + 正文，整段应远大于旧上限 2800
    expect(out.length).toBeGreaterThan(2800);
    expect(out.length).toBeLessThanOrEqual(7500 + 200);
    expect(out.endsWith("…")).toBe(true);
    // 深切片回归守卫：旧代码 JSON 2800 截断时，3000 字符的正文切片不存在 → 断言失败
    expect(out).toContain(draft.slice(0, 3000));
  });

  it("generate_chart 批量/chartIndex 返回 data.charts 时正确识别已插入状态与 QA block", () => {
    const okOut = formatToolObservationForLlm("generate_chart", {
      success: true,
      summary: "已生成 1 张图",
      data: {
        count: 1,
        charts: [
          {
            insertedSection: "results",
            verifiedInBody: true,
            imageUrl: "/api/charts/c1.png",
            bodyExcerpt: "![Fig 1](/api/charts/c1.png)",
          },
        ],
      },
    });
    expect(okOut).toContain("inserted=results");
    expect(okOut).toContain("verified=true");
    expect(okOut).not.toContain("未进正文");

    const blockedOut = formatToolObservationForLlm("generate_chart", {
      success: true,
      summary: "已生成 1 张图",
      data: {
        count: 1,
        charts: [
          {
            insertedSection: "results",
            verifiedInBody: true,
            imageUrl: "/api/charts/c2.png",
            qaReport: { verdict: "block" },
          },
        ],
      },
    });
    expect(blockedOut).toContain("qaReport=block");
    expect(blockedOut).toContain("replaceImageUrl");
  });
});
