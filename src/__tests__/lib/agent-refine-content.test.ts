import { describe, expect, it, vi, beforeEach } from "vitest";
import type { AgentContext } from "@/lib/agent/types";

// P0 防数据丢失：refine_content 写回时必须用项目内整节做 Refiner 底稿，
// 模型传片段不能覆盖整节；Refiner 输出异常过短时拒绝写回。
const { prismaMock, runAgentRefineContent, persistAgentDraft } = vi.hoisted(() => ({
  prismaMock: {
    project: { findFirst: vi.fn() },
    section: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
  runAgentRefineContent: vi.fn(),
  persistAgentDraft: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: prismaMock }));

vi.mock("@/lib/agent/writing/writing-runner", () => ({
  runAgentRefineContent,
}));

vi.mock("@/lib/agent/project-refresh", () => ({
  getAgentProjectSnapshot: vi.fn().mockResolvedValue({
    mode: "review",
    references: [{}, {}],
  }),
}));

vi.mock("@/lib/agent/project-persist", () => ({
  persistAgentDraft,
}));

// 延迟引入工具，等 vi.mock 生效
import { refineContentTool } from "@/lib/agent/tools/refine-content";

function makeCtx(): AgentContext {
  return {
    userId: "u1",
    projectId: "p1",
    signal: new AbortController().signal,
    budget: { maxIterations: 32, currentIteration: 0, maxToolCalls: 64, toolCallCount: 0 },
  } as unknown as AgentContext;
}

const STORED = "完整章节正文内容……".repeat(60);
const REFINED = "修正后的完整章节正文……".repeat(60);

describe("refine_content 写回保护（P0 防片段覆盖）", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.section.findUnique.mockResolvedValue({ content: STORED });
    persistAgentDraft.mockResolvedValue({ sectionKey: "introduction", referencesAdded: 0 });
    runAgentRefineContent.mockResolvedValue({ draft: REFINED, charCount: REFINED.length });
  });

  it("模型传片段时，以项目内整节为 Refiner 底稿（片段不覆盖）", async () => {
    const result = await refineContentTool.execute(
      { section: "introduction", draftText: "只有一小段", feedback: "修正引用编号" },
      makeCtx(),
    );
    expect(result.success).toBe(true);
    expect(runAgentRefineContent).toHaveBeenCalledWith(
      expect.objectContaining({ draft: STORED }),
    );
    expect(persistAgentDraft).toHaveBeenCalledWith(
      "u1",
      "p1",
      "introduction",
      REFINED,
    );
  });

  it("Refiner 输出异常过短时拒绝写回（防二次覆盖）", async () => {
    runAgentRefineContent.mockResolvedValue({ draft: "短", charCount: 1 });
    const result = await refineContentTool.execute(
      { section: "introduction", draftText: STORED, feedback: "改一处引用" },
      makeCtx(),
    );
    expect(result.success).toBe(false);
    expect(String(result.error)).toMatch(/异常过短/);
    expect(persistAgentDraft).not.toHaveBeenCalled();
  });

  it("项目内章节为空时回退模型 draftText", async () => {
    prismaMock.section.findUnique.mockResolvedValue({ content: null });
    runAgentRefineContent.mockResolvedValue({ draft: "基于片段的修正稿", charCount: 10 });
    const result = await refineContentTool.execute(
      { section: "introduction", draftText: "模型片段", feedback: "补内容" },
      makeCtx(),
    );
    expect(result.success).toBe(true);
    expect(runAgentRefineContent).toHaveBeenCalledWith(
      expect.objectContaining({ draft: "模型片段" }),
    );
  });
});

const LONG_INTRO = "引言正文内容铺陈……".repeat(200); // ~2000
const STILL_LONG = "仍偏长的引言段落。".repeat(140); // ~1260，超过 1100
const SHORT_ENOUGH = "缩短后的引言保留论证链与引用[1]。".repeat(52); // ~936，落在 900–1100

describe("refine_content 缩短模式", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.section.findUnique.mockResolvedValue({ content: LONG_INTRO });
    persistAgentDraft.mockResolvedValue({ sectionKey: "introduction", referencesAdded: 0 });
  });

  it("简介一点时走 shorten，第一次仍超上限则再压一次", async () => {
    runAgentRefineContent
      .mockResolvedValueOnce({ draft: STILL_LONG, charCount: STILL_LONG.length })
      .mockResolvedValueOnce({ draft: SHORT_ENOUGH, charCount: SHORT_ENOUGH.length });

    const result = await refineContentTool.execute(
      {
        section: "introduction",
        feedback: "引言太多了 简介一点。目标 900–1100 字。",
      },
      makeCtx(),
    );

    expect(runAgentRefineContent).toHaveBeenCalledTimes(2);
    expect(runAgentRefineContent).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ mode: "shorten", draft: LONG_INTRO }),
    );
    expect(runAgentRefineContent.mock.calls[1][0].feedback).toMatch(/字数未达标/);
    expect(result.success).toBe(true);
    expect(result.summary).toMatch(/900|1100/);
    expect(persistAgentDraft).toHaveBeenCalledTimes(1);
  });

  it("两次仍超上限时不报已修正并写回", async () => {
    runAgentRefineContent.mockResolvedValue({
      draft: STILL_LONG,
      charCount: STILL_LONG.length,
    });

    const result = await refineContentTool.execute(
      {
        section: "introduction",
        feedback: "请把本节大幅精简（目标 900–1100 字）",
      },
      makeCtx(),
    );

    expect(runAgentRefineContent).toHaveBeenCalledTimes(2);
    expect(result.success).toBe(false);
    expect(String(result.error)).toMatch(/未达标|仍为/);
    expect(result.summary).not.toMatch(/已修正并写回/);
    expect(persistAgentDraft).toHaveBeenCalled();
  });

  it("简介一点未给数字时仍按 40% 拒绝骤减", async () => {
    runAgentRefineContent.mockResolvedValue({ draft: "短", charCount: 1 });
    const result = await refineContentTool.execute(
      { section: "introduction", feedback: "引言太多了 简介一点" },
      makeCtx(),
    );
    expect(result.success).toBe(false);
    expect(String(result.error)).toMatch(/异常过短/);
    expect(persistAgentDraft).not.toHaveBeenCalled();
  });

  it("有目标区间且压到下限时不按 40% 误覆盖拒绝", async () => {
    const original = "长引言段落内容……".repeat(400); // ~3200
    prismaMock.section.findUnique.mockResolvedValue({ content: original });
    const shortened = "缩短后的引言保留论证链与引用[1]。".repeat(52); // ~936 < 40% of original
    runAgentRefineContent.mockResolvedValue({
      draft: shortened,
      charCount: shortened.length,
    });

    const result = await refineContentTool.execute(
      {
        section: "introduction",
        feedback: "请把本节大幅精简（目标 900–1100 字）",
      },
      makeCtx(),
    );

    expect(shortened.length).toBeLessThan(original.length * 0.4);
    expect(result.success).toBe(true);
    expect(persistAgentDraft).toHaveBeenCalled();
  });
});

const THIN_INTRO = "引言已有内容段落。".repeat(68); // ~612
const SHRUNK_INTRO = "引言已有内容段落。".repeat(60); // ~540
const EXPANDED_INTRO = "扩写后的引言保留论证链与引用[1]。".repeat(55); // ~990

describe("refine_content 扩写模式", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.section.findUnique.mockResolvedValue({ content: THIN_INTRO });
    persistAgentDraft.mockResolvedValue({ sectionKey: "introduction", referencesAdded: 0 });
  });

  it("偏薄扩写第一次变短则再补一轮", async () => {
    runAgentRefineContent
      .mockResolvedValueOnce({ draft: SHRUNK_INTRO, charCount: SHRUNK_INTRO.length })
      .mockResolvedValueOnce({ draft: EXPANDED_INTRO, charCount: EXPANDED_INTRO.length });

    const result = await refineContentTool.execute(
      {
        section: "introduction",
        feedback: "当前偏薄，建议扩写/补强。目标 900–1200 字。",
      },
      makeCtx(),
    );

    expect(runAgentRefineContent).toHaveBeenCalledTimes(2);
    expect(runAgentRefineContent).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ mode: "expand", draft: THIN_INTRO }),
    );
    expect(result.success).toBe(true);
    expect(persistAgentDraft).toHaveBeenCalledTimes(1);
  });

  it("扩写两次仍变短则不写回", async () => {
    runAgentRefineContent.mockResolvedValue({
      draft: SHRUNK_INTRO,
      charCount: SHRUNK_INTRO.length,
    });

    const result = await refineContentTool.execute(
      {
        section: "introduction",
        feedback: "写引言并保存到当前项目（当前偏薄，建议扩写/补强）",
      },
      makeCtx(),
    );

    expect(runAgentRefineContent).toHaveBeenCalledTimes(2);
    expect(result.success).toBe(false);
    expect(String(result.error)).toMatch(/未达标|仍为|偏薄/);
    expect(result.summary).not.toMatch(/已修正并写回/);
    expect(persistAgentDraft).not.toHaveBeenCalled();
  });
});

