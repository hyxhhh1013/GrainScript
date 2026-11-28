import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkBlueprintReviseGate,
  checkDraftSearchGate,
  citationCheckReportReady,
  hasCitationRefineSuccess,
  isAcademicPaperPipelineGoal,
  isAbstractFinishGoal,
  isCitationApplyGoal,
  isCitationCheckGoal,
  isDiagnoseStyleGoal,
  isExistingRefsOnlyGoal,
  isOutlineRevisionGoal,
  isReferenceClassificationGoal,
  isReviewRequestGoal,
  isReviewWritingGoal,
  isSectionDraftGoal,
  mergeFollowUpGoalHint,
  mergeGoalWithIntentHint,
  namedDraftSectionKey,
  namedWriteActionSectionKey,
  parseLiteratureImportTarget,
  pickIntentNudge,
  pickIntentStopAsk,
  referenceClassificationNudge,
  resolveApPipelineStep,
  runLandedSectionWrite,
} from "@/lib/agent/core/goal-intents";
import type { IntentClosureContext } from "@/lib/agent/core/goal-intents";
import type { ToolObservation } from "@/lib/agent/types";

/** 成功观察快捷构造 */
const ok = (tool: string, data?: unknown): ToolObservation => ({
  tool,
  success: true,
  ...(data !== undefined ? { data } : {}),
});

describe("goal-intents", () => {
  it("detects diagnose and draft goals", () => {
    expect(isDiagnoseStyleGoal("看看项目现在卡在哪，建议下一步")).toBe(true);
    expect(isSectionDraftGoal("写引言")).toBe(true);
    expect(isSectionDraftGoal("检索并导入 1 篇文献")).toBe(false);
    expect(isReviewWritingGoal("写一篇生物炭综述")).toBe(true);
    expect(isReviewWritingGoal("优先补引用")).toBe(true);
    expect(isReviewWritingGoal("修补已写的综述正文（evidence_unbound）：勿硬挂")).toBe(false);
    expect(isSectionDraftGoal("修补已写的综述正文（evidence_unbound）：未绑到文献")).toBe(true);
  });

  it("isSectionDraftGoal is regex-only; follow-up inherit lives in classifyIntent", () => {
    expect(isSectionDraftGoal("A")).toBe(false);
    expect(isSectionDraftGoal("继续")).toBe(false);
  });

  it("allows search during draft follow-up", () => {
    expect(checkDraftSearchGate("A", "search_knowledge", [], "draft").ok).toBe(true);
    expect(checkDraftSearchGate("nonsense", "search_knowledge", [], "draft").ok).toBe(true);
    expect(checkDraftSearchGate("写引言", "search_knowledge", [], "literature").ok).toBe(true);
  });

  it("parses literature import target count", () => {
    expect(parseLiteratureImportTarget("检索并导入文献")).toBe(15);
    expect(parseLiteratureImportTarget("写生物炭土壤改良综述")).toBe(30);
    expect(parseLiteratureImportTarget("导入 5 篇相关文献")).toBe(5);
    expect(parseLiteratureImportTarget("至少 40 篇文献")).toBe(40);
    expect(parseLiteratureImportTarget("搜一篇生物炭论文")).toBe(1);
    expect(parseLiteratureImportTarget("找几篇热解相关文献")).toBe(15);
  });

  it("literature hunt hint is import-for-this-paper not D3 gap report", () => {
    const text = mergeGoalWithIntentHint("按本题检索并导入相关文献");
    expect(text).toContain("备文献");
    expect(text).toContain("研究缺口识别");
    expect(text).toContain("list_references");
    expect(text).toContain("search_knowledge");
    expect(text).toContain("knowledgeHitIndices");
    expect(text).toContain("确认题目");
  });

  it("treats 基于 N 条文献修订大纲 as outline revision, not a search", () => {
    const goal = "基于 27 条文献修订大纲";
    expect(isOutlineRevisionGoal(goal)).toBe(true);
    expect(isExistingRefsOnlyGoal("先用现有 27 篇修订大纲，不要再 search_external")).toBe(
      true,
    );
    expect(mergeGoalWithIntentHint(goal, null)).toMatch(/禁止 search_external/);
  });

  it("detects citation check goals", () => {
    expect(isCitationCheckGoal("继续修正引用")).toBe(true);
    expect(isCitationCheckGoal("检查当前引用")).toBe(true);
    expect(isCitationCheckGoal("核查引文")).toBe(true);
    expect(isCitationCheckGoal("核对引文")).toBe(true);
    expect(isCitationCheckGoal("检索并导入文献")).toBe(false);
  });

  it("detects academic-paper pipeline goals", () => {
    const goal = "按 academic-paper 流程继续：起草→引用检查→双语摘要→审查";
    expect(isAcademicPaperPipelineGoal(goal)).toBe(true);
    expect(isCitationCheckGoal(goal)).toBe(false);
    expect(isSectionDraftGoal(goal)).toBe(false);
    expect(resolveApPipelineStep(goal, [])).toBeNull();
  });

  it("attribution failures trap AP flow in citation_fix", () => {
    const goal = "按 academic-paper 流程继续：起草→引用检查→双语摘要→审查";
    const attr = [
      ok("write_section", { persisted: true }),
      ok("validate_citations", {
        exportReady: false,
        phase5Passed: false,
        attributionBlocked: true,
        grounding: { suspiciousCount: 21, blocksExport: true },
      }),
    ];
    expect(resolveApPipelineStep(goal, attr)).toBe("citation_fix");
    expect(isCitationApplyGoal("好", attr)).toBe(true);
  });

  it("resolves pipeline steps after drafting, validate and refine", () => {
    const goal = "按 academic-paper 流程继续：起草→引用检查→双语摘要→审查";
    const drafted = [ok("write_section", { persisted: true })];
    expect(resolveApPipelineStep(goal, drafted)).toBe("citation_check");
    const afterValidate = [...drafted, ok("validate_citations", { exportReady: false })];
    expect(resolveApPipelineStep(goal, afterValidate)).toBe("citation_fix");
    const afterRefine = [
      ...afterValidate,
      ok("refine_content", { persisted: true }),
    ];
    expect(resolveApPipelineStep(goal, afterRefine)).toBe("abstract");
  });

  it("keeps drafting tools unblocked on an empty project (no write_section yet)", () => {
    const goal = "按 academic-paper 流程继续：起草→引用检查→双语摘要→审查";
    expect(resolveApPipelineStep(goal, [])).toBeNull();
    const afterValidate = [
      ok("validate_citations", { exportReady: false, gate: { refCount: 0, citationCount: 0 } }),
    ];
    expect(resolveApPipelineStep(goal, afterValidate)).toBeNull();
  });

  it("review step completes with either run_review_rounds or review_content", () => {
    const goal = "按 academic-paper 流程继续：起草→引用检查→双语摘要→审查";
    const beforeReview = [
      ok("write_section", { persisted: true }),
      ok("validate_citations", { exportReady: false }),
      ok("refine_content", { persisted: true }),
      ok("write_bilingual_abstract"),
    ];
    expect(resolveApPipelineStep(goal, beforeReview)).toBe("review");
    expect(
      resolveApPipelineStep(goal, [...beforeReview, ok("run_review_rounds")]),
    ).toBeNull();
    expect(
      resolveApPipelineStep(goal, [...beforeReview, ok("review_content")]),
    ).toBeNull();
  });

  it("detects citation apply after validate report with issues", () => {
    const observations = [ok("validate_citations", { exportReady: false })];
    expect(isCitationApplyGoal("好", observations)).toBe(true);
    expect(isCitationApplyGoal("好", [])).toBe(false);
    expect(citationCheckReportReady(observations)).toBe(true);
    const afterRefine = [
      ...observations,
      ok("refine_content", { persisted: true }),
    ];
    expect(hasCitationRefineSuccess(afterRefine)).toBe(true);
  });

  it("自查通过后（0 问题）不再误判为引用修正", () => {
    const cleanValidate = [
      ok("write_section", { persisted: true, section: "introduction" }),
      ok("validate_citations", {
        exportReady: true,
        phase5Passed: true,
        grounding: { suspiciousCount: 0 },
      }),
    ];
    expect(isCitationApplyGoal("继续", cleanValidate)).toBe(false);
    expect(isCitationApplyGoal("好", cleanValidate)).toBe(false);
  });

  it("自查通过后（0 问题）不把 AP 流程顶到引用修正阶段", () => {
    const goal = "按 academic-paper 流程继续：起草→引用检查→双语摘要→审查";
    const cleanValidate = [
      ok("validate_citations", {
        exportReady: true,
        phase5Passed: true,
        grounding: { suspiciousCount: 0 },
      }),
    ];
    expect(resolveApPipelineStep(goal, cleanValidate)).not.toBe("citation_fix");
  });

  it("draft allows search after context read", () => {
    expect(checkDraftSearchGate("写引言", "search_external", [], "draft").ok).toBe(true);
    expect(checkDraftSearchGate("写引言", "search_knowledge", [
      ok("inspect_project"),
    ], "draft").ok).toBe(true);
    expect(
      checkDraftSearchGate("写引言", "search_knowledge", [], "draft", {
        sourceKey: "biochar.pdf",
      }).ok,
    ).toBe(true);
  });

  it("review writing allows search to gather refs", () => {
    expect(checkDraftSearchGate("写一篇生物炭综述", "search_external", []).ok).toBe(
      true,
    );
  });

  it("evidence_unbound 修补 blocks search and import even if 综述 is in the goal", () => {
    const goal =
      "修补已写的综述正文（evidence_unbound）：6 张主张未绑到文献（C1），勿硬挂 [n]";
    expect(checkDraftSearchGate(goal, "search_external", []).ok).toBe(false);
    expect(checkDraftSearchGate(goal, "import_reference", [], "review_write").ok).toBe(
      false,
    );
  });

  it("literature hunt allows search without prior read", () => {
    expect(
      checkDraftSearchGate(
        "检索并导入 1 篇与生物炭相关的文献",
        "search_external",
        [],
      ).ok,
    ).toBe(true);
  });

  it("checkBlueprintReviseGate blocks writing while blueprint revision is open", () => {
    const openMsgs = [{ role: "user", content: "【检查点】用户要求修改写作蓝图" }];
    expect(checkBlueprintReviseGate(openMsgs, "write_section").ok).toBe(false);
    expect(checkBlueprintReviseGate(openMsgs, "generate_writing_blueprint").ok).toBe(true);
  });

  it("namedDraftSectionKey and namedWriteActionSectionKey respect negation prefixes", () => {
    expect(namedDraftSectionKey("写引言")).toBe("introduction");
    expect(namedDraftSectionKey("不要写引言")).toBeNull();
    expect(namedWriteActionSectionKey("写方法部分")).toBe("methods");
    expect(namedWriteActionSectionKey("不要写方法部分")).toBeNull();
  });
});

describe("intent continuation pickers", () => {
  function ctx(overrides: Partial<IntentClosureContext> = {}): IntentClosureContext {
    return {
      goal: "",
      observations: [],
      searchedOk: false,
      importCount: 0,
      importTarget: 15,
      refTotal: 0,
      wroteOk: false,
      ...overrides,
    };
  }

  const AP_GOAL = "按 academic-paper 流程继续：起草→引用检查→双语摘要→审查";

  it("returns null when nothing is incomplete", () => {
    expect(pickIntentNudge(ctx())).toBeNull();
    expect(pickIntentStopAsk(ctx())).toBeNull();
  });

  it("nudges academic-paper citation_fix step after drafting + validate with issues", () => {
    const observations = [
      ok("write_section", { persisted: true }),
      ok("validate_citations", { exportReady: false }),
    ];
    expect(pickIntentNudge(ctx({ goal: AP_GOAL, observations }))).toContain(
      "refine_content",
    );
  });

  it("does not nudge citation_check before drafting; nudges after drafting begins", () => {
    expect(pickIntentNudge(ctx({ goal: AP_GOAL }))).toBeNull();
    expect(
      pickIntentNudge(
        ctx({ goal: AP_GOAL, observations: [ok("write_section", { persisted: true })] }),
      ),
    ).toContain("validate_citations");
    expect(pickIntentStopAsk(ctx({ goal: AP_GOAL }))).toBeNull();
  });

  it("nudges literature hunt toward import after a search", () => {
    const nudge = pickIntentNudge(
      ctx({ goal: "检索并导入 5 篇文献", searchedOk: true, refTotal: 0, importTarget: 5 }),
    );
    expect(nudge).toContain("import_reference");
  });

  it("stops to ask user for draft when write_section not persisted", () => {
    const nudge = pickIntentNudge(ctx({ goal: "写引言", refTotal: 5 }));
    expect(nudge).toContain("write_section");
    expect(nudge).toContain("introduction");
    expect(nudge).not.toContain("下一未写子节");
    const stop = pickIntentStopAsk(ctx({ goal: "写引言", refTotal: 5 }));
    expect(stop).toContain("继续写");
    expect(
      pickIntentNudge(ctx({ goal: "A", intentKind: "draft", refTotal: 5 })),
    ).toContain("下一未写子节");
    expect(
      pickIntentNudge(ctx({ goal: "开始吧", intentKind: "ap_full", refTotal: 5 })),
    ).toContain("write_section");
  });

  it("treats a persisted refine of the named section as the draft landing", () => {
    const goal = "写引言并保存到当前项目（当前偏薄，建议扩写/补强）";
    expect(namedDraftSectionKey(goal)).toBe("introduction");
    const landed = runLandedSectionWrite([
      ok("refine_content", {
        section: "introduction",
        persisted: { sectionKey: "introduction", referencesAdded: 0 },
        charCount: 2069,
      }),
    ]);
    expect(landed).toBe(true);
    expect(
      pickIntentNudge(ctx({ goal, intentKind: "draft", wroteOk: landed })),
    ).toBeNull();
    expect(runLandedSectionWrite([
      ok("refine_content", { section: "introduction", persisted: null, charCount: 2069 }),
    ])).toBe(false);
    const retry = pickIntentNudge(ctx({ goal, intentKind: "draft", wroteOk: false }));
    expect(retry).toContain("refine_content(section=introduction");
    expect(retry).not.toContain("下一未写子节");
  });

  it("prioritizes review_write over nothing when refs enough but body missing", () => {
    const c = ctx({ goal: "写一篇生物炭综述", refTotal: 30, importTarget: 30 });
    expect(pickIntentNudge(c)).toContain("subsectionTitle");
    expect(pickIntentNudge(c)).toContain("literature_body");
    expect(pickIntentStopAsk(c)).toContain("综述正文尚未写回");
  });

  it("short continue does not prescribe the next tool", () => {
    expect(mergeFollowUpGoalHint("继续", [], "draft")).toBeNull();
    expect(mergeFollowUpGoalHint("继续", [], "review_write")).toBeNull();
    expect(mergeFollowUpGoalHint("好", [], null)).toBeNull();
    const src = readFileSync(resolve("src/lib/agent/core/goal-intents.ts"), "utf8");
    expect(src).not.toContain("用户已说继续写");
    expect(src).not.toContain("用户说「继续」是接着写");
  });

  it("nudge order and stop-ask order diverge for AP pipeline + literature", () => {
    const observations = [
      ok("write_section", { persisted: true }),
      ok("validate_citations", { exportReady: false }),
    ];
    const c = ctx({
      goal: "按 academic-paper 流程继续：起草→引用检查→双语摘要→审查，并检索导入 5 篇文献",
      observations,
      refTotal: 2,
      importTarget: 5,
      importCount: 0,
    });
    expect(pickIntentNudge(c)).toContain("refine_content");
    expect(pickIntentStopAsk(c)).toContain("本轮已导入");
  });

  it("abstract_finish: 收口/定稿目标识别", () => {
    expect(isAbstractFinishGoal("帮我收口，写双语摘要")).toBe(true);
    expect(isAbstractFinishGoal("把摘要补一下")).toBe(true);
    expect(isAbstractFinishGoal("引用核查一下")).toBe(false);
    expect(
      isAbstractFinishGoal("按 academic-paper 流程继续：起草→引用检查→双语摘要→审查"),
    ).toBe(false);
  });

  it("abstract_finish: 未写摘要时 nudge 到 write_bilingual_abstract；已写后不再 nudge", () => {
    const goal = "帮我收口写摘要";
    expect(pickIntentNudge(ctx({ goal }))).toContain("write_bilingual_abstract");
    expect(
      pickIntentNudge(ctx({ goal, observations: [ok("write_bilingual_abstract")] })),
    ).toBeNull();
  });

  it("review_request: 审查/审稿目标识别（与综述写作、收口摘要、普通看引言区分）", () => {
    expect(isReviewRequestGoal("帮我审查一下这篇论文")).toBe(true);
    expect(isReviewRequestGoal("按审稿意见修改")).toBe(true);
    expect(isReviewRequestGoal("帮我看看这篇初稿有没有问题")).toBe(true);
    expect(isReviewRequestGoal("写一篇生物炭综述")).toBe(false);
    expect(isReviewRequestGoal("帮我收口写摘要")).toBe(false);
    expect(isReviewRequestGoal("帮我看看引言怎么写")).toBe(false);
    expect(isReviewRequestGoal("帮我看看这组数据")).toBe(false);
  });

  it("review_request: 未出审查报告时 nudge；已审查后不再 nudge", () => {
    const goal = "帮我审查这篇论文";
    const nudge = pickIntentNudge(ctx({ goal }));
    expect(nudge).toContain("run_review_rounds");
    expect(
      pickIntentNudge(ctx({ goal, observations: [ok("run_review_rounds")] })),
    ).toBeNull();
  });
});

describe("文献分类编码意图", () => {
  it("识别分类编码类目标，不误伤普通分三类/分类讨论写作", () => {
    expect(isReferenceClassificationGoal("先做文献分类编码")).toBe(true);
    expect(isReferenceClassificationGoal("给这些文献分个类")).toBe(true);
    expect(isReferenceClassificationGoal("写引言")).toBe(false);
    expect(isReferenceClassificationGoal("帮我检索文献")).toBe(false);
    expect(isReferenceClassificationGoal("把生物炭按热解温度分三类讨论")).toBe(false);
    expect(isReferenceClassificationGoal("在引言中介绍催化剂的分类标准")).toBe(false);
  });

  it("nudge 引导一次 list_references + save_reference_classification，禁止多次检索", () => {
    const nudge = referenceClassificationNudge();
    expect(nudge).toContain("list_references");
    expect(nudge).toContain("save_reference_classification");
    expect(nudge).toContain("禁止用多次");
  });
});
