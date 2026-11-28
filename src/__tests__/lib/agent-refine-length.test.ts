import { describe, expect, it } from "vitest";
import {
  buildLengthRetryFeedback,
  isCollapsedRefineDraft,
  isExpandFeedback,
  isOutsideCharRange,
  isShortenFeedback,
  isSubsectionScopedFeedback,
  parseTargetCharRange,
  resolveExpandCharRange,
  resolveTargetCharRange,
} from "@/lib/agent/writing/refine-length";
import { buildRefinerPrompt, buildRefinerSystemPrompt } from "@/lib/prompts/writing";

describe("isShortenFeedback", () => {
  it("认用户说引言太多、简介一点", () => {
    expect(isShortenFeedback("引言太多了 简介一点")).toBe(true);
  });

  it("认带字数区间的大幅精简", () => {
    expect(
      isShortenFeedback("请把本节大幅精简（目标 900–1100 字，比现有 2020 字明显更短）"),
    ).toBe(true);
  });

  it("不把偏薄扩写当成缩短", () => {
    expect(isShortenFeedback("当前偏薄，建议扩写/补强")).toBe(false);
    expect(isExpandFeedback("当前偏薄，建议扩写/补强")).toBe(true);
    expect(isExpandFeedback("引言太多了 简介一点")).toBe(false);
  });

  it("不把改引用或删连接词当成缩短", () => {
    expect(isShortenFeedback("修正引用编号 [7]→[4]")).toBe(false);
    expect(isShortenFeedback("建议精简「综上所述/总而言之」类表述")).toBe(false);
  });
});

describe("parseTargetCharRange", () => {
  it("读出 900–1100 字", () => {
    expect(
      parseTargetCharRange("请把本节大幅精简（目标 900–1100 字）"),
    ).toEqual({ min: 900, max: 1100 });
  });

  it("不把全文 8000–12000 误当成节目标", () => {
    expect(
      parseTargetCharRange("目标字数 8000–12000（本节约 1500 字）。请把本节压到 900-1100 字。"),
    ).toEqual({ min: 900, max: 1100 });
  });

  it("压到 800 字时给出上限带", () => {
    expect(parseTargetCharRange("把引言压到 800 字")).toEqual({
      min: 680,
      max: 800,
    });
  });

  it("不把比现有 2020 字当成区间", () => {
    expect(parseTargetCharRange("比现有 2020 字明显更短")).toBeNull();
  });
});

describe("resolveTargetCharRange", () => {
  it("简介一点且未给数字时，上限取原文 70%", () => {
    expect(resolveTargetCharRange("引言太多了 简介一点", 2020)).toEqual({
      min: 808,
      max: 1414,
    });
  });

  it("有显式区间时优先生效", () => {
    expect(
      resolveTargetCharRange("请把本节大幅精简（目标 900–1100 字）", 2020),
    ).toEqual({ min: 900, max: 1100 });
  });

  it("扩写未给数字时下限是原文，不允许变短", () => {
    expect(resolveExpandCharRange("当前偏薄，建议扩写/补强", 607)).toEqual({
      min: 607,
      max: 1518,
    });
  });

  it("原文已超过反馈里的区间上限时，扩写上限不再塌缩成 min–min 死区", () => {
    const range = resolveExpandCharRange("扩写补强本节（目标 1400–1800 字）", 2011);
    expect(range).toEqual({ min: 2011, max: 5028 });
    expect(isOutsideCharRange(2439, range!)).toBe(false);
  });

  it("小节定向精简不把小节字数当整节硬上限", () => {
    expect(isSubsectionScopedFeedback("把 3.2 小节精简到 600–800 字")).toBe(true);
    expect(isSubsectionScopedFeedback("把本节 3.2 和全文一起压到 900–1100 字")).toBe(false);
    expect(resolveTargetCharRange("把 3.2 小节精简到 600–800 字", 6500)).toBeNull();
  });
});

describe("collapse and miss helpers", () => {
  it("未给区间时短于原文 40% 视为误覆盖", () => {
    expect(isCollapsedRefineDraft(2020, 700, null)).toBe(true);
    expect(isCollapsedRefineDraft(2020, 900, null)).toBe(false);
  });

  it("有区间时允许压到下限，但不允许低于下限一半", () => {
    const range = { min: 900, max: 1100 };
    expect(isCollapsedRefineDraft(3000, 980, range)).toBe(false);
    expect(isCollapsedRefineDraft(3000, 200, range)).toBe(true);
  });

  it("retry 反馈带上当前字数和区间", () => {
    const text = buildLengthRetryFeedback("简介一点", 1527, { min: 900, max: 1100 });
    expect(text).toContain("1527");
    expect(text).toContain("900");
    expect(text).toContain("1100");
    expect(text).toContain("删除");
    expect(isOutsideCharRange(1527, { min: 900, max: 1100 })).toBe(true);
  });

  it("扩写 retry 要求补写而不是删", () => {
    const text = buildLengthRetryFeedback(
      "当前偏薄，建议扩写/补强",
      548,
      { min: 900, max: 1200 },
      "expand",
    );
    expect(text).toContain("548");
    expect(text).toMatch(/补写|展开/);
    expect(text).not.toContain("删除重复铺陈");
  });
});

describe("refiner shorten prompts", () => {
  it("缩短模式允许删铺陈，不沿用禁止删除的审稿提示", () => {
    const system = buildRefinerSystemPrompt("review", "shorten");
    expect(system).toContain("把一节写短");
    expect(system).not.toContain("严禁为了'通过审查'而直接删除引用");
    const user = buildRefinerPrompt({
      contextText: "无",
      feedback: "简介一点。目标 900–1100 字。",
      content: "长引言",
      isFixOnly: true,
      mode: "shorten",
    });
    expect(user).toContain("字数区间是硬约束");
    expect(user).toContain("删重复铺陈");
  });
});
