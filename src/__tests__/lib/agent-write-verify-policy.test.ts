import { describe, expect, it } from "vitest";
import {
  resolveWritePipelineMode,
  sectionWantsLlmVerify,
  shouldAllowWritePatchRefine,
  userAskedSectionLlmVerify,
} from "@/lib/agent/writing/write-verify-policy";

describe("sectionWantsLlmVerify", () => {
  it("结果/讨论/摘要/结论必审", () => {
    for (const key of ["results", "discussion", "abstract", "conclusion"]) {
      expect(sectionWantsLlmVerify(key, "review")).toBe(true);
      expect(sectionWantsLlmVerify(key, "research")).toBe(true);
    }
  });

  it("引言/背景/综述正文默认不审", () => {
    for (const key of ["introduction", "background", "literature_body"]) {
      expect(sectionWantsLlmVerify(key, "review")).toBe(false);
      expect(sectionWantsLlmVerify(key, "research")).toBe(false);
    }
  });

  it("方法：研究型审，综述不审", () => {
    expect(sectionWantsLlmVerify("methods", "research")).toBe(true);
    expect(sectionWantsLlmVerify("methods", "review")).toBe(false);
  });
});

describe("resolveWritePipelineMode", () => {
  const base = {
    sectionKey: "introduction",
    projectMode: "review",
    globalAutoFix: true,
  };

  it("总开关开着时引言只出初稿，结果走全套", () => {
    expect(resolveWritePipelineMode({ ...base, sectionKey: "introduction" })).toBe("fast");
    expect(resolveWritePipelineMode({ ...base, sectionKey: "results" })).toBe("full");
  });

  it("关掉总开关后全部只出初稿", () => {
    expect(resolveWritePipelineMode({ ...base, sectionKey: "results", globalAutoFix: false })).toBe("fast");
  });

  it("用户说审查这一节时低风险节也走全套", () => {
    expect(resolveWritePipelineMode({ ...base, userAskedVerify: true })).toBe("full");
  });

  it("工具显式 autoFix/pipelineMode 可加码或减码", () => {
    expect(resolveWritePipelineMode({ ...base, explicitAutoFix: true })).toBe("full");
    expect(resolveWritePipelineMode({ ...base, sectionKey: "results", explicitAutoFix: false })).toBe("fast");
    expect(resolveWritePipelineMode({ ...base, requestedPipelineMode: "full" })).toBe("full");
  });
});

describe("userAskedSectionLlmVerify / patch refine", () => {
  it("认「审查这一节」，不把全文审查当成写节加码", () => {
    expect(userAskedSectionLlmVerify("请审查这一节")).toBe(true);
    expect(userAskedSectionLlmVerify("提交审查")).toBe(true);
    expect(userAskedSectionLlmVerify("对全文做四维审查")).toBe(false);
  });

  it("初稿路径在总开关开着时仍允许质检定向修正", () => {
    expect(shouldAllowWritePatchRefine({ pipelineMode: "fast", globalAutoFix: true })).toBe(true);
    expect(shouldAllowWritePatchRefine({ pipelineMode: "full", globalAutoFix: true })).toBe(false);
    expect(shouldAllowWritePatchRefine({ pipelineMode: "fast", globalAutoFix: false })).toBe(false);
  });
});
