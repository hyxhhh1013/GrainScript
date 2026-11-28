/**
 * 用户 goal 意图门禁 — 抗跨会话记忆带偏 / 写稿时无谓检索
 *
 * Wave 3.9 冻结：不要再加口语 isXxxGoal / checkXxxGate。
 * 意图应写入会话快照；见 docs/plans/W3-AP-INTENT-QUALITY.md
 */

import type { IntentClosureKind, IntentKind } from "@/contracts/agent-intent";
import { isWriteSectionSettled } from "@/contracts/writing-qa";
import { withRule } from "@/lib/agent/core/agent-rules";
import type { ToolObservation } from "@/lib/agent/types";
import { validateHasHardIssues } from "@/lib/agent/core/reflect";

export type { IntentKind, IntentClosureKind } from "@/contracts/agent-intent";

export type GoalIntentGateResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * `undefined` = 调用方尚未分类（测试/旧调用可回退正则）；
 * `null` 或具体 kind = 本轮已分类，只认 kind，不再对 goal 跑意图正则。
 */
function matchesIntent(
  intentKind: IntentKind | null | undefined,
  kinds: readonly IntentKind[],
  fallback: () => boolean,
): boolean {
  if (intentKind === undefined) return fallback();
  return intentKind !== null && kinds.includes(intentKind);
}

/** 该工具是否存在成功记录 */
function hasSuccessfulTool(
  observations: readonly ToolObservation[],
  toolName: string,
): boolean {
  return observations.some((o) => o.tool === toolName && o.success);
}

/** 工具成功且已写回项目（data.persisted 非空；对应摘要里的「已写回」语义） */
function hasPersistedTool(
  observations: readonly ToolObservation[],
  toolName: string,
): boolean {
  return observations.some(
    (o) =>
      o.tool === toolName
      && o.success
      && o.data != null
      && (o.data as { persisted?: unknown }).persisted != null,
  );
}

/** 累计成功导入篇数（import_reference.data.imported，含批量） */
export function sumImportedCount(observations: readonly ToolObservation[]): number {
  return observations
    .filter((o) => o.tool === "import_reference" && o.success)
    .reduce((n, o) => {
      const imported = (o.data as { imported?: unknown } | undefined)?.imported;
      return n + (typeof imported === "number" ? imported : Number(imported) || 0);
    }, 0);
}

/** 诊断卡点：必须先看最新项目快照 */
export function isDiagnoseStyleGoal(goal: string): boolean {
  return /卡在哪|项目现状|诊断|进度如何|现在怎样|看看项目|建议下一步|缺什么|瓶颈/.test(
    goal,
  );
}

/** 把已有未引用文献织入正文，不是再检索导入 */
export function isWeaveExistingCitationsGoal(goal: string): boolean {
  if (/外部(新增|补)|仍要(检索|导入)|补到\s*\d+\s*篇|目标总篇数/.test(goal)) {
    return false;
  }
  return /补引用?|挂引用|挂到正文|补入正文|织入(正文|对应子节|未引用)|现有未引用|不导入新文献/.test(goal);
}

/** 明确要求检索/导入文献 */
export function isLiteratureHuntGoal(goal: string): boolean {
  if (isWeaveExistingCitationsGoal(goal)) return false;
  return /检索|搜索|搜一篇|搜几篇|导入.*文献|找.*文献|search.*paper|文献库|导入\s*\d|补充.*文献|找几篇|备齐.*文献|扩充.*文献/.test(
    goal,
  );
}

/**
 * 事故门：用户要按已有文献改大纲，不是再搜一轮。
 * 「基于 N 条文献修订大纲」曾被模型当成覆盖缺口去 search_external，空检索再把整轮打成失败。
 */
export function isOutlineRevisionGoal(goal: string): boolean {
  return /修订大纲|改(一?下)?大纲|更新大纲|生成大纲|基于.{0,16}文献.{0,12}(大纲|提纲|结构)/.test(
    goal,
  );
}

/** 用户明确只要现有文献，不要再检索 */
export function isExistingRefsOnlyGoal(goal: string): boolean {
  return /用现有(文献|材料|的)|先用现有|不要再(检索|搜索|search)|不要\s*search_external/i.test(
    goal,
  );
}

/** 明确要求对引用文献做分类编码 / 打标签 */
export function isReferenceClassificationGoal(goal: string): boolean {
  return /分类编码|文献分类|给.{0,4}文献分类|文献.*分类|分类.*文献|打标签|文献打标|给.{0,4}文献分\S*类/.test(goal);
}

/** 综述 / literature review（文献体量要求更高） */
export function isEvidenceUnboundRepairGoal(goal: string): boolean {
  return /evidence_unbound/.test(goal)
    || (/修补已写/.test(goal) && /未绑到文献/.test(goal));
}

export function isReviewWritingGoal(goal: string): boolean {
  if (isEvidenceUnboundRepairGoal(goal)) return false;
  if (isWeaveExistingCitationsGoal(goal)) return true;
  return /综述|literature\s*review|literature_body|系统综述|文献综述/i.test(goal);
}

/** academic-paper 多步流程（起草→引用检查→双语摘要→审查） */
export function isAcademicPaperPipelineGoal(goal: string): boolean {
  return (
    /academic-paper\s*流程|八阶段流程|完整流程继续/i.test(goal)
    || /起草→引用|引用检查→双语|双语摘要→审查|引用.*→.*摘要.*→.*审查/.test(goal)
  );
}

/**
 * 收口 / 定稿 / 摘要 目标：正文够长时默认路由到 write_bilingual_abstract。
 * 与多步流程、引用核查互斥（各自有独立路由）。
 */
export function isAbstractFinishGoal(goal: string): boolean {
  if (isAcademicPaperPipelineGoal(goal)) return false;
  if (isCitationCheckGoal(goal)) return false;
  return /收口|定稿|写摘要|写个摘要|双语摘要|补摘要|完成摘要|摘要收尾|摘要.{0,8}(?:补|写|完成)|(?:补|写|完成).{0,4}摘要|abstract(?!.*审查)/i.test(
    goal,
  );
}

/**
 * 审查 / 审稿 目标（含粘贴的外审意见）：路由到 run_review_rounds / review_content，
 * 有外审意见则 parse_revision_comments → apply_revision_item。
 * 与多步流程、收口摘要、引用核查互斥；注意与「综述(review 模式)写作」区分。
 */
export function isReviewRequestGoal(goal: string): boolean {
  if (isAcademicPaperPipelineGoal(goal)) return false;
  if (isAbstractFinishGoal(goal)) return false;
  if (isCitationCheckGoal(goal)) return false;
  return /审查|审稿|外审|审阅|审一下|审一遍|修改意见|审稿意见|帮我审|帮我看看.{0,6}(?:全文|初稿|草稿|论文|写得怎么样|问题)|review\s*rounds|run_review/i.test(
    goal,
  );
}

export type ApPipelineStep =
  | "citation_check"
  | "citation_fix"
  | "abstract"
  | "review";

function hasSuccessfulAbstractWrite(observations: readonly ToolObservation[]): boolean {
  // 摘要工具成功即算（对应摘要「已生成/已写回」语义）
  return hasSuccessfulTool(observations, "write_bilingual_abstract");
}

function hasSuccessfulReview(observations: readonly ToolObservation[]): boolean {
  // run_review_rounds 走 Passport Phase 7 轮次；review_content 一次性四维审查，
  // 两者都产出四维审查报告，任一成功即视为 review 步完成
  return (
    hasSuccessfulTool(observations, "run_review_rounds")
    || hasSuccessfulTool(observations, "review_content")
  );
}

/** 最近一次成功 validate_citations 是否仍有必须改的硬检（越界等；软可疑不算） */
function lastValidateHasHardIssues(
  observations: readonly ToolObservation[],
): boolean {
  for (let i = observations.length - 1; i >= 0; i--) {
    const o = observations[i];
    if (o.tool !== "validate_citations" || !o.success) continue;
    return validateHasHardIssues(o);
  }
  return false;
}

/** 解析 academic-paper 流程当前应执行的子步骤 */
export function resolveApPipelineStep(
  goal: string,
  observations: readonly ToolObservation[],
  intentKind?: IntentKind | null,
): ApPipelineStep | null {
  if (!matchesIntent(intentKind, ["ap_full"], () => isAcademicPaperPipelineGoal(goal))) {
    return null;
  }
  // 起草未开始（尚无 write_section 成功）→ 不套流水线门禁，放行检索/导入/大纲/写节。
  // 空项目（无文献无正文）不该被顶到「引用检查/修正」，否则会封死补文献、写正文的入口。
  if (!hasSuccessfulTool(observations, "write_section")) return null;
  if (!citationCheckReportReady(observations)) return "citation_check";
  // 仅当 validate 报告确实发现待修问题才进「引用修正」；写完自查的干净报告（0 问题）
  // 不应把起草中的会话顶到修正阶段（否则后续 write_section 会被 side-trip 门禁误拦）。
  if (lastValidateHasHardIssues(observations) && !hasCitationRefineSuccess(observations)) {
    return "citation_fix";
  }
  if (!hasSuccessfulAbstractWrite(observations)) return "abstract";
  if (!hasSuccessfulReview(observations)) return "review";
  return null;
}

/** 引用核查 / 错引检查（应对齐 validate_citations，勿逐条 read_reference） */
export function isCitationCheckGoal(goal: string): boolean {
  if (isLiteratureHuntGoal(goal)) return false;
  if (isAcademicPaperPipelineGoal(goal)) return false;
  return (
    /引用核查|引用检查|检查引用|核查引用|核查引文|检查引文|核对引文|引文核查|引文检查|检查.*引用|检查.*引文|当前引用|validate.*citation|citation.*check|错引|越界引用|(?:引用|引文).*(问题|归属|接地|修正|纠正)/i.test(
      goal,
    )
    || (/继续.*(修正|纠正).*(?:引用|引文)|修正.*(?:引用|引文)|核对.*(?:引用|引文)/.test(goal))
  );
}

function hasSuccessfulValidateCitations(observations: readonly ToolObservation[]): boolean {
  return hasSuccessfulTool(observations, "validate_citations");
}

/** 本轮是否已成功产出引用核查报告 */
export function citationCheckReportReady(observations: readonly ToolObservation[]): boolean {
  return hasSuccessfulValidateCitations(observations);
}

/** 短确认：用户同意执行上轮引用修正方案（跟聊 goal 常为「好」） */
const CITATION_APPLY_SHORT =
  /^(好|好的|可以|行|开始|执行|确认|同意|继续|按方案|就这样)[。!！?？\s]*$/;

/** 用户已确认应用引用修正（须已有 validate_citations 报告且确实发现问题） */
export function isCitationApplyGoal(
  goal: string,
  observations: readonly ToolObservation[],
): boolean {
  if (!citationCheckReportReady(observations)) return false;
  // 写完自查的干净报告（0 问题）不算「待修正」：跟聊「好/继续」只是泛认可，
  // 不应被解释为「同意执行引用修正」（否则 checkCitationSideTripGate 会误拦 write_section）。
  if (!lastValidateHasHardIssues(observations)) return false;
  const g = goal.trim();
  if (CITATION_APPLY_SHORT.test(g)) return true;
  return /执行.*修正|按.*方案.*改|开始.*refine|应用.*修正|修正.*引用|改引|refine_content/i.test(
    g,
  );
}

/** 本轮是否已成功 refine_content 写回 */
export function hasCitationRefineSuccess(observations: readonly ToolObservation[]): boolean {
  return hasPersistedTool(observations, "refine_content");
}

/**
 * 文献导入目标篇数。
 * 综述默认 **30**；普通检索/备文献默认 **15**（降低空转）；
 * 「导入N篇」尊重数字（上限 50）；「一篇」→1。
 */
export function parseLiteratureImportTarget(goal: string): number {
  const m =
    goal.match(/导入\s*(\d+)\s*篇/)
    || goal.match(/搜\s*(\d+)\s*篇/)
    || goal.match(/找\s*(\d+)\s*篇/)
    || goal.match(/至少\s*(\d+)\s*篇/)
    || goal.match(/(\d+)\s*篇/);
  if (m) return Math.min(Math.max(Number(m[1]), 1), 50);
  if (/一篇|1\s*篇|搜一篇/.test(goal) && !isReviewWritingGoal(goal)) return 1;
  if (isReviewWritingGoal(goal)) return 30;
  if (/几篇|若干|多篇|一批|一些文献/.test(goal)) return 15;
  if (isLiteratureHuntGoal(goal)) return 15;
  return 15;
}

const SECTION_NAME_PATTERNS: ReadonlyArray<{
  key: string;
  nameRe: RegExp;
  actionRe: RegExp;
}> = [
  {
    key: "background",
    nameRe: /研究现状|background/i,
    actionRe: /(?:写|改|扩写|重写|起草|润色).{0,8}(?:研究现状|背景)/i,
  },
  {
    key: "literature_body",
    nameRe: /综述正文|literature_body/i,
    actionRe: /(?:写|改|扩写|重写|起草|润色).{0,8}(?:综述正文|literature_body)/i,
  },
  {
    key: "introduction",
    nameRe: /引言|introduction/i,
    actionRe: /(?:写|改|扩写|重写|起草|润色).{0,8}引言|(?:write|draft|revise)\s+(?:the\s+)?introduction/i,
  },
  {
    key: "methods",
    nameRe: /方法|methods/i,
    actionRe: /(?:写|改|扩写|重写|起草|润色).{0,8}方法|(?:write|draft|revise)\s+(?:the\s+)?methods/i,
  },
  {
    key: "results",
    nameRe: /结果|results/i,
    actionRe: /(?:写|改|扩写|重写|起草|润色).{0,8}结果|(?:write|draft|revise)\s+(?:the\s+)?results/i,
  },
  {
    key: "discussion",
    nameRe: /讨论|discussion/i,
    actionRe: /(?:写|改|扩写|重写|起草|润色).{0,8}讨论|(?:write|draft|revise)\s+(?:the\s+)?discussion/i,
  },
  {
    key: "conclusion",
    nameRe: /结论|conclusion/i,
    actionRe: /(?:写|改|扩写|重写|起草|润色).{0,8}结论|(?:write|draft|revise)\s+(?:the\s+)?conclusion/i,
  },
  {
    key: "abstract",
    nameRe: /摘要|abstract/i,
    actionRe: /(?:写|改|扩写|重写|起草|润色).{0,8}摘要|(?:write|draft|revise)\s+(?:the\s+)?abstract/i,
  },
];

function hasNegationPrefix(text: string, matchIndex: number): boolean {
  const before = text.slice(Math.max(0, matchIndex - 6), matchIndex);
  return /禁止|不要|别|勿/.test(before);
}

/** 用户这句话点名的章节 key（带否定前缀过滤）。没点名则 null，续跑仍按蓝图下一节。 */
export function namedDraftSectionKey(goal: string): string | null {
  for (const { key, nameRe } of SECTION_NAME_PATTERNS) {
    const match = nameRe.exec(goal);
    if (!match) continue;
    if (hasNegationPrefix(goal, match.index)) continue;
    return key;
  }
  return null;
}

/** 明确带「写/改/扩写/重写/起草/润色」动作的章节识别（供 turn-decision 与意图共用） */
export function namedWriteActionSectionKey(goal: string): string | null {
  for (const { key, actionRe } of SECTION_NAME_PATTERNS) {
    const match = actionRe.exec(goal);
    if (!match) continue;
    if (hasNegationPrefix(goal, match.index)) continue;
    return key;
  }
  return null;
}

/** refine_content 已把整节写回时返回章节 key。只返回修正稿不算。 */
export function persistedRefineSectionKey(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const row = data as { persisted?: unknown; section?: unknown };
  if (row.persisted == null || row.persisted === false) return null;
  if (typeof row.section === "string" && row.section.trim()) return row.section.trim();
  if (typeof row.persisted === "object") {
    const key = (row.persisted as { sectionKey?: unknown }).sectionKey;
    if (typeof key === "string" && key.trim()) return key.trim();
  }
  return null;
}

/**
 * 本轮起草是否已经落稿。
 * write_section 收口（含质检拦截）或 refine_content 已 persist 都算，
 * 避免偏薄扩写成功后被当成「还没 write_section」再去写下一节。
 */
export function runLandedSectionWrite(observations: readonly ToolObservation[]): boolean {
  return observations.some((o) => {
    if (!o.success) return false;
    if (o.tool === "write_section") return isWriteSectionSettled(o.data);
    if (o.tool === "refine_content") return persistedRefineSectionKey(o.data) != null;
    return false;
  });
}

/** 起草某一节（引言/讨论/综述等），非检索任务。仅供 classifyIntent 使用。 */
export function isSectionDraftGoal(goal: string): boolean {
  if (isEvidenceUnboundRepairGoal(goal) || /修补已写/.test(goal)) return true;
  if (isLiteratureHuntGoal(goal)) return false;
  if (isAcademicPaperPipelineGoal(goal)) return false;
  return (
    /写引言|写讨论|写方法|写结果|写结论|写综述|起草|扩写.*节|write\s*(the\s*)?(introduction|discussion|review)/i.test(
      goal,
    )
    || (/写/.test(goal)
      && /引言|讨论|方法|结果|结论|综述|introduction|discussion|literature/i.test(goal))
  );
}

const BLUEPRINT_REVISE_BLOCKED = new Set([
  "write_section",
  "refine_content",
  "generate_table",
  "generate_chart",
  "draft_mechanism_figure",
  "illustrate_mechanism_figure",
  "plot_peak_stack",
  "plot_panel_grid",
  "plot_curve_overlay",
  "generate_xrd_analysis",
]);

/**
 * 最近一条用户检查点若是「修改写作蓝图」且之后还没批准，禁止写节和插表。
 * 机器注入的【本轮任务】/ Tool result 跳过，继续往前找检查点原文。
 */
export function blueprintReviseStillOpen(
  messages: readonly { role: string; content: string }[],
): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role !== "user") continue;
    const text = message.content;
    if (/用户已批准写作蓝图/.test(text)) return false;
    if (/用户要求修改写作蓝图/.test(text)) return true;
  }
  return false;
}

export function checkBlueprintReviseGate(
  messages: readonly { role: string; content: string }[],
  toolName: string,
): GoalIntentGateResult {
  if (!blueprintReviseStillOpen(messages)) return { ok: true };
  if (!BLUEPRINT_REVISE_BLOCKED.has(toolName)) return { ok: true };
  return {
    ok: false,
    error:
      "用户要求先改写作蓝图。请 generate_writing_blueprint 写回后再请用户确认，"
      + "不要在这一轮 write_section、refine_content 或生成占位表。",
  };
}

export function citeExistingNudge(): string {
  return (
    "【系统】本轮是补引用：把项目里已有、正文未引用的文献织入对应子节。"
    + "禁止 search_* / import_reference，也不要再问要不要外部新增。"
    + "如需核对多篇文献摘要，请用 read_reference(indices=[...]) 一次批量读取（最多 30 篇），禁止逐条循环调用 read_reference。"
    + "读一次对应章节后立刻用 refine_content（挂引到已有主张）或 write_section(..., subsectionTitle=缺口子节) 写回。"
    + "窗口已到文末就不要再 read_section。"
  );
}

/**
 * 写章节时可以检索。只拦 evidence_unbound：主张没对上已有题录时，不许为了挂编号去搜新文献。
 */
export function checkDraftSearchGate(
  goal: string,
  toolName: string,
  _observations: readonly ToolObservation[] = [],
  _intentKind?: IntentKind | null,
  _params?: Record<string, unknown>,
): GoalIntentGateResult {
  if (
    isEvidenceUnboundRepairGoal(goal)
    && (toolName === "search_external"
      || toolName === "search_knowledge"
      || toolName === "import_reference")
  ) {
    return {
      ok: false,
      error:
        "evidence_unbound 表示主张卡没对上已有题录，禁止为此去检索/导入。"
        + "请继续 write_section 扩写该节，或改主张措辞；勿硬挂 [n]。",
    };
  }
  return { ok: true };
}

export function outlineRevisionNudge(): string {
  return (
    "【系统】本轮是修订/生成大纲：list_references 或 inspect 后立刻 generate_outline（可用 userSkeleton）。"
    + "禁止 search_external / search_knowledge；某主题文献少就在大纲里标「待补」，不要把空检索当成任务失败。"
  );
}

/** 诊断任务开场系统提示（注入 messages） */
export function diagnoseGoalNudge(): string {
  return (
    "【系统】本轮是诊断任务：必须先调用 inspect_project，再基于最新快照用中文说明缺口与 1～3 个下一步。"
    + "【近期对话记忆】仅供参考，不能替代 inspect；不要直接 import_reference / write_section。"
  );
}

/**
 * 跟聊短确认（继续/好/A）。
 * 单个数字是菜单选项，不是「继续写」：选项 1 可能是补文献。
 */
export function isShortContinueGoal(goal: string): boolean {
  const g = goal.trim();
  return /^(好|好的|可以|行|开始吧?|开始写|动手|写吧|执行|确认|同意|继续|按方案|按建议做|就这样|都做|全做|全做了|全部做|一起做|嗯|哦|是的|对|A|a|ok|OK|yes)[。!！?？\s]*$/.test(
    g,
  );
}

/** 写节任务开场提示 */
export function draftGoalNudge(goal = "", intentKind?: IntentKind | null): string {
  if (matchesIntent(intentKind, ["review_write"], () => isReviewWritingGoal(goal))) {
    const n = parseLiteratureImportTarget(goal);
    return withRule(
      withRule(
        `【系统】写综述：按蓝图主张与已绑定编号 [n] 直接把当前批次（相邻「连着写」子节一并写完）正文与引用一次写齐，不必先精读全库，也不要写完再停下来问要不要配引用。`
          + `参考文献通常至少约 ${n} 篇；不足且用户要补文献时再检索导入。`,
        "review-subsection",
      ),
      "catalog-then-read",
    );
  }
  return withRule(
    withRule(
      withRule(
        "【系统】本轮目标是写章节：按蓝图当前这一批写。相邻「连着写」同一轮都写完再停，「写完停」只写一节。用户点名某一节时只写那一节。"
        + "缺大纲时系统会先问用户出一版或贴骨架，不要跳过这一问。"
        + "按主张、已绑定编号 [n] 和已有数据一次把正文与引用写齐，不必先精读全库，不要写完停下来问要不要配引用。不要自动画机理图。"
        + "除非用户明确要求检索，否则不要先 search_external。",
        "draft-missing-refs",
      ),
      "no-argument-blueprint",
    ),
    "catalog-then-read",
  );
}

/** 检索导入任务开场提示 */
export function literatureHuntNudge(goal = ""): string {
  const n = parseLiteratureImportTarget(goal);
  return (
    "【系统】本轮是给当前论文备文献，不是方向页的「研究缺口识别」，也不是扫实验室四方向。"
    + "先 list_references 看已有篇数；已经够用就停下来汇报，问要不要确认题目后生成大纲。"
    + `不足则先 search_knowledge 一次（query 跟题目走），用 import_reference(knowledgeHitIndices) 导入相关度高的本地 PDF。`
    + `本地不足再 search_external，默认目标约 ${n} 篇。外部命中多为摘要，不要作为首选。`
    + "禁止换同义词连搜本地库：一次检索已按篇去重、题目锚定、IDF 排序。有 files 立刻导入建议序号，不要勾选全部命中。"
    + "禁止未确认题目就 generate_outline。禁止为对齐四方向去搜烟草/茶学/控释肥/烟花。"
    + "用户只给一个过宽词（如「热解」）时先问 2～3 个限定词或正式题目，不要按分类全集批量导入。"
    + "用户确认入库后停下来汇报篇数并请用户确认题目。"
    + "已有 ≥8 篇本地全文时，下一步只给「用推荐题目 / 自拟题目」，禁止默认选项「再补检索到 30 篇」。"
    + "命中离题则说明；禁止改题；禁止编造 hitJson；禁止写缺口识别长报告。"
  );
}

/** 文献分类编码任务开场提示 */
export function referenceClassificationNudge(): string {
  return (
    "【系统】本轮是文献分类编码：先 list_references 一次拿到全量文献（含编号与来源），"
    + "再一次性调用 save_reference_classification 提交全部分类（refIndex 1 基 → sourceName/category）。"
    + "禁止用多次 list_references 关键词检索来『分类』（既不落库又低效）；"
    + "分类用本文大纲/蓝图主题词（如 生物油 / 合成气 / 碳材料），不要用烟草/茶学等其它实验室方向当标签。"
    + "sourceName 填知识库源文件名，外部导入无 PDF 用标题或 DOI 标识。"
    + "完成后用中文汇报各类别覆盖的文献编号。"
  );
}

/** 引用核查任务开场提示 */
export function citationCheckNudge(): string {
  return (
    "【系统】本轮是引用核查：可选 list_references 或 read_section 看正文，"
    + "然后立刻 validate_citations（一次检查全文：越界硬检 + 文献表与正文是否对齐 + 语义可疑项）。"
    + "用中文汇报 unused 未引用编号与 suspicious [n]；文献表远多于正文引用时必须问用户补引或删除，不要说引用已符合要求。"
    + "仅对个别可疑编号再 read_reference。"
    + "禁止无报告地连读多篇 read_reference；禁止 search_* / import_reference / write_bilingual_abstract。"
  );
}

/** academic-paper 流程子步骤提示 */
export function apPipelineNudge(
  goal: string,
  observations: readonly ToolObservation[],
  intentKind?: IntentKind | null,
): string {
  const step = resolveApPipelineStep(goal, observations, intentKind);
  switch (step) {
    case "citation_check":
      return (
        "【系统】academic-paper 流程·①引用检查：可选 read_section，然后立刻 validate_citations（一次全文）。"
        + "用中文汇报 unused 与 suspicious [n]；表远多于正文引用时不要说已符合要求。禁止 search/import/写摘要。"
      );
    case "citation_fix":
      return withRule(
        "【系统】academic-paper 流程·②引用修正：按 validate 报告，read_section(literature_body/background) "
          + "+ refine_content(section=..., draftText=全文, feedback=改引清单, persistToProject=true) 写回。"
          + "不要只 read；修正完成前禁止 write_bilingual_abstract。",
        "citation-refine-writeback",
      );
    case "abstract":
      return (
        "【系统】academic-paper 流程·③双语摘要：立刻 write_bilingual_abstract 写回 abstract（唯一空白节）。"
        + "不要再去检索或逐条 read_reference。"
      );
    case "review":
      return (
        "【系统】academic-paper 流程·④审查：调用 run_review_rounds（Phase 7 轮次）或 review_content 产出四维度审查报告。"
      );
    default:
      // null 有两种情况：起草未开始，或全流程已完成
      if (!hasSuccessfulTool(observations, "write_section")) {
        return (
          "【系统】academic-paper 流程·起草：先按需补配置/文献/大纲（缺什么先用工具补），"
          + "再逐节 write_section 写正文；正文写完后再进入引用检查/摘要/审查。"
        );
      }
      return (
        "【系统】academic-paper 流程各步已完成。可 inspect_project 确认，或指定下一步。"
      );
  }
}

/** 用户确认修正方案后的跟聊提示 */
export function citationApplyNudge(): string {
  return withRule(
    "【系统】用户已确认引用修正方案。请按上轮清单执行："
      + "1) read_section(literature_body) 取全文；"
      + "2) refine_content(section=literature_body, draftText=全文, feedback=修正清单, persistToProject=true)；"
      + "3) 若 background/introduction 也有错引，同样 read_section + refine_content。"
      + "禁止 search_external / search_knowledge / import_reference / write_bilingual_abstract / write_section。",
    "citation-refine-writeback",
  );
}

/** 写综述前文献不足时的提醒 */
export function reviewRefsShortageNudge(refCount: number, target = 30): string | null {
  if (refCount >= target) return null;
  return (
    `【系统】当前项目参考文献仅 ${refCount} 篇，写综述通常至少需要约 ${target} 篇。`
    + "请先 search_knowledge 一次并 import_reference 导入相关本地 PDF，不足再 search_external 批量导入，"
    + "达到体量后再按蓝图子节 write_section(literature_body, subsectionTitle=…)。不要只用两三篇硬写综述。"
  );
}

/** 意图续跑用尽：写入 finalThought，停下来问用户（非假 user 续跑） */
export function buildIntentStopAskUser(opts: {
  kind:
    | "literature"
    | "draft"
    | "review_write"
    | "citation"
    | "citation_apply"
    | "pipeline_fix"
    | "pipeline_abstract"
    | "pipeline_review"
    | "abstract_finish"
    | "review_request";
  refTotal: number;
  importTarget: number;
  importCount: number;
}): string {
  if (opts.kind === "pipeline_fix") {
    return (
      "\n\n——\n引用修正尚未写回。请说「继续修正引用」或直接让 Agent 对 literature_body 执行 refine_content。"
    );
  }
  if (opts.kind === "pipeline_abstract" || opts.kind === "abstract_finish") {
    return (
      "\n\n——\n双语摘要尚未写回。请说「写摘要」或「write_bilingual_abstract」。"
    );
  }
  if (opts.kind === "pipeline_review" || opts.kind === "review_request") {
    return (
      "\n\n——\n审查尚未运行。请说「运行审查」或「run_review_rounds / review_content」。"
    );
  }
  if (opts.kind === "citation_apply") {
    return (
      "\n\n——\n引用修正尚未写回。你可以说「继续修正」或「对 literature_body 执行 refine_content」。"
    );
  }
  if (opts.kind === "citation") {
    return (
      "\n\n——\n引用核查尚未出报告。你可以说「继续核查」或「运行 validate_citations 并汇报可疑引用」。"
    );
  }
  if (opts.kind === "draft") {
    return (
      "\n\n——\n章节尚未写回。你可以直接说「继续写」或补充要求（例如先改大纲、先补文献）。"
    );
  }
  if (opts.kind === "review_write") {
    return (
      `\n\n——\n文献约 ${opts.refTotal} 篇（目标约 ${opts.importTarget}），综述正文尚未写回。`
      + "可以说「继续凑文献」「直接写综述」或调整目标篇数。"
    );
  }
  return (
    `\n\n——\n本轮已导入约 ${opts.importCount} 篇，项目现有 ${opts.refTotal} 篇`
    + `（目标约 ${opts.importTarget}）。可以说「继续检索导入」「先用现有文献」或指定篇数。`
  );
}

/** 双语摘要收口任务开场提示 */
export function abstractFinishNudge(): string {
  return (
    "【系统】本轮是摘要收口：先确认正文是否已齐全，然后直接调用 write_bilingual_abstract 写回双语摘要。"
    + "不要去检索文献或重写其它章节。"
  );
}

/** 论文审查 / 外审修订任务开场提示 */
export function reviewRequestNudge(): string {
  return (
    "【系统】本轮是论文审查或外审修订：若用户粘贴了外审/修改意见，先 parse_revision_comments 再逐条 apply_revision_item；"
    + "否则直接调用 run_review_rounds 或 review_content 产出四维度审查报告，不要额外检索文献或重写整节。"
  );
}

/** 按已分类 kind 取开场/跟聊 hint；kind 为空则无 hint */
export function nudgeForKind(
  kind: IntentKind | null | undefined,
  goal: string,
  observations: readonly ToolObservation[] = [],
): string | null {
  if (!kind) return null;
  switch (kind) {
    case "ap_full":
      return apPipelineNudge(goal, observations, kind);
    case "citation_apply":
      return citationApplyNudge();
    case "diagnose":
      return diagnoseGoalNudge();
    case "citation":
      return citationCheckNudge();
    case "classify":
      return referenceClassificationNudge();
    case "abstract_finish":
      return abstractFinishNudge();
    case "review_request":
      return reviewRequestNudge();
    case "literature":
      return literatureHuntNudge(goal);
    case "draft":
    case "review_write":
      if (isWeaveExistingCitationsGoal(goal)) return citeExistingNudge();
      return draftGoalNudge(goal, kind);
    default:
      return null;
  }
}

/** 跟聊时按已分类 kind 注入意图提示（如「好」→ 引用修正） */
export function mergeFollowUpGoalHint(
  goal: string,
  observations: readonly ToolObservation[],
  intentKind?: IntentKind | null,
): string | null {
  if (isWeaveExistingCitationsGoal(goal)) {
    return citeExistingNudge();
  }
  // 短确认不指定下一工具。模型按对话决定检索、回答或写。
  if (isShortContinueGoal(goal)) return null;
  if (intentKind !== undefined) {
    return (
      nudgeForKind(intentKind, goal, observations)
      ?? (isOutlineRevisionGoal(goal) && !isLiteratureHuntGoal(goal)
        ? outlineRevisionNudge()
        : null)
    );
  }
  if (isAcademicPaperPipelineGoal(goal)) {
    return apPipelineNudge(goal, observations);
  }
  if (isCitationApplyGoal(goal, observations)) {
    return citationApplyNudge();
  }
  if (isDiagnoseStyleGoal(goal)) {
    return diagnoseGoalNudge();
  }
  if (isCitationCheckGoal(goal)) {
    return citationCheckNudge();
  }
  if (isReferenceClassificationGoal(goal)) {
    return referenceClassificationNudge();
  }
  if (isOutlineRevisionGoal(goal) && !isLiteratureHuntGoal(goal)) {
    return outlineRevisionNudge();
  }
  if (isSectionDraftGoal(goal)) {
    return draftGoalNudge(goal);
  }
  return null;
}

/** 把意图提示并进首条用户消息，避免额外假 user 轮次 */
export function mergeGoalWithIntentHint(
  goal: string,
  intentKind?: IntentKind | null,
): string {
  if (isWeaveExistingCitationsGoal(goal)) {
    return `${goal}\n\n${citeExistingNudge()}`;
  }
  if (intentKind !== undefined) {
    const hint =
      nudgeForKind(intentKind, goal, [])
      ?? (isOutlineRevisionGoal(goal) && !isLiteratureHuntGoal(goal)
        ? outlineRevisionNudge()
        : null);
    return hint ? `${goal}\n\n${hint}` : goal;
  }
  if (isAcademicPaperPipelineGoal(goal)) {
    return `${goal}\n\n${apPipelineNudge(goal, [])}`;
  }
  if (isDiagnoseStyleGoal(goal)) {
    return `${goal}\n\n${diagnoseGoalNudge()}`;
  }
  if (isCitationCheckGoal(goal)) {
    return `${goal}\n\n${citationCheckNudge()}`;
  }
  if (isReferenceClassificationGoal(goal)) {
    return `${goal}\n\n${referenceClassificationNudge()}`;
  }
  if (isOutlineRevisionGoal(goal) && !isLiteratureHuntGoal(goal)) {
    return `${goal}\n\n${outlineRevisionNudge()}`;
  }
  if (isLiteratureHuntGoal(goal)) {
    return `${goal}\n\n${literatureHuntNudge(goal)}`;
  }
  if (isSectionDraftGoal(goal)) {
    return `${goal}\n\n${draftGoalNudge(goal)}`;
  }
  return goal;
}

/* ==================== 意图收尾续跑表（agentNode 提前结束时用） ==================== */

/**
 * 意图续跑判断所需的会话上下文。
 * agentNode 在 Agent 提前结束时计算一次注入，避免各处重复 parse goal / observations。
 */
export interface IntentClosureContext {
  goal: string;
  observations: ToolObservation[];
  /** 本轮已分类意图；缺省则闭包回退 goal 正则（仅测试） */
  intentKind?: IntentKind | null;
  /** 本轮是否有检索成功 */
  searchedOk: boolean;
  /** 本轮累计成功导入篇数 */
  importCount: number;
  /** 文献目标篇数 */
  importTarget: number;
  /** 项目现有文献数 */
  refTotal: number;
  /** 是否已成功 write_section 写回（含批量） */
  wroteOk: boolean;
}

export interface IntentClosureEntry {
  kind: IntentClosureKind;
  /** 该意图处于「未完成」状态（主导且缺关键动作） */
  isIncomplete: (ctx: IntentClosureContext) => boolean;
  /** 续跑轻推（预算用尽前每轮注入） */
  nudge: (ctx: IntentClosureContext) => string | null;
  /** 停下问用户 */
  stopAsk: (ctx: IntentClosureContext) => string | null;
}

function importedOk(ctx: IntentClosureContext): boolean {
  return ctx.refTotal >= ctx.importTarget || ctx.importCount >= ctx.importTarget;
}

function reviewShort(ctx: IntentClosureContext): string | null {
  return isReviewWritingGoal(ctx.goal)
    ? reviewRefsShortageNudge(ctx.refTotal, ctx.importTarget)
    : null;
}

function stopAskOpts(ctx: IntentClosureContext): {
  refTotal: number;
  importTarget: number;
  importCount: number;
} {
  return {
    refTotal: ctx.refTotal,
    importTarget: ctx.importTarget,
    importCount: ctx.importCount,
  };
}

const INTENT_CLOSURES: Record<IntentClosureKind, IntentClosureEntry> = {
  pipeline_fix: {
    kind: "pipeline_fix",
    isIncomplete: (ctx) =>
      resolveApPipelineStep(ctx.goal, ctx.observations, ctx.intentKind) === "citation_fix",
    nudge: () =>
      withRule(
        "【系统】academic-paper 流程·引用修正：read_section(literature_body) 后立刻 "
          + "refine_content(section=literature_body, draftText=全文, feedback=validate 报告中的改引清单, persistToProject=true)。"
          + "background/introduction 有错引时同样 refine。不要写摘要直到 refine 写回。",
        "citation-refine-writeback",
      ),
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "pipeline_fix", ...stopAskOpts(ctx) }),
  },
  pipeline_abstract: {
    kind: "pipeline_abstract",
    isIncomplete: (ctx) =>
      resolveApPipelineStep(ctx.goal, ctx.observations, ctx.intentKind) === "abstract",
    nudge: () =>
      "【系统】academic-paper 流程·双语摘要：引用已修正，请立刻 write_bilingual_abstract 写回 abstract。",
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "pipeline_abstract", ...stopAskOpts(ctx) }),
  },
  abstract_finish: {
    kind: "abstract_finish",
    isIncomplete: (ctx) =>
      matchesIntent(ctx.intentKind, ["abstract_finish"], () => isAbstractFinishGoal(ctx.goal))
      && !hasSuccessfulAbstractWrite(ctx.observations),
    nudge: () =>
      "【系统】本轮是收口/摘要：调用 write_bilingual_abstract 写回 abstract（中英双语）。"
      + "不要再去检索或逐条 read_reference；正文不足时先说明还差哪些节。",
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "abstract_finish", ...stopAskOpts(ctx) }),
  },
  review_request: {
    kind: "review_request",
    isIncomplete: (ctx) =>
      matchesIntent(ctx.intentKind, ["review_request"], () => isReviewRequestGoal(ctx.goal))
      && !hasSuccessfulReview(ctx.observations),
    nudge: () =>
      "【系统】本轮是审查/审稿：调用 run_review_rounds（Phase 7 轮次）或 review_content 产出四维报告。"
      + "若粘贴了外审意见，先 parse_revision_comments 解析，再 apply_revision_item 逐条修改写回。"
      + "不要重写正文或检索导入。",
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "review_request", ...stopAskOpts(ctx) }),
  },
  pipeline_review: {
    kind: "pipeline_review",
    isIncomplete: (ctx) =>
      resolveApPipelineStep(ctx.goal, ctx.observations, ctx.intentKind) === "review",
    nudge: () =>
      "【系统】academic-paper 流程·审查：请调用 run_review_rounds（Phase 7 轮次）或 review_content 产出审查报告。",
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "pipeline_review", ...stopAskOpts(ctx) }),
  },
  pipeline_check: {
    kind: "pipeline_check",
    isIncomplete: (ctx) =>
      resolveApPipelineStep(ctx.goal, ctx.observations, ctx.intentKind) === "citation_check",
    nudge: () =>
      "【系统】academic-paper 流程·引用检查：请立刻 validate_citations（一次全文），汇报 suspicious [n]。",
    // 引用检查未出报告时无专属「问用户」文案，落到通用收尾
    stopAsk: () => null,
  },
  citation_apply: {
    kind: "citation_apply",
    isIncomplete: (ctx) =>
      matchesIntent(
        ctx.intentKind,
        ["citation_apply"],
        () => isCitationApplyGoal(ctx.goal, ctx.observations),
      )
      && !hasCitationRefineSuccess(ctx.observations),
    nudge: () =>
      withRule(
        "【系统】用户已确认引用修正，但尚未 refine_content 写回。"
          + "请 read_section(literature_body) 后立刻 refine_content(section=literature_body, draftText=全文, feedback=上轮修正清单)。"
          + "background/introduction 有错引时同样处理。不要 search/import/写摘要。",
        "citation-refine-writeback",
      ),
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "citation_apply", ...stopAskOpts(ctx) }),
  },
  literature: {
    kind: "literature",
    isIncomplete: (ctx) =>
      matchesIntent(
        ctx.intentKind,
        ["literature", "review_write"],
        () => isLiteratureHuntGoal(ctx.goal) || Boolean(reviewShort(ctx)),
      ) && !importedOk(ctx) && ctx.importCount === 0,
    nudge: (ctx) => {
      if (ctx.importCount === 0 && ctx.refTotal < ctx.importTarget && ctx.searchedOk) {
        return `【系统】已检索但项目文献仍不足（现有 ${ctx.refTotal} 篇，目标约 ${ctx.importTarget} 篇）。`
          + `请立刻批量 import_reference(knowledgeHitIndices 或 hitIndices, query, why≥8字)；不要换关键词再 search_knowledge。本地不足再 search_external。`;
      }
      if (!ctx.searchedOk && ctx.refTotal < ctx.importTarget) {
        return `【系统】写综述/备文献需要约 ${ctx.importTarget} 篇，当前仅 ${ctx.refTotal} 篇。`
          + "请先 search_knowledge 一次，import_reference(knowledgeHitIndices) 导入本地 PDF；不足再 search_external。";
      }
      return `【系统】已有/本轮导入合计仍不足：项目 ${ctx.refTotal} 篇，本轮导入约 ${ctx.importCount} 篇，目标约 ${ctx.importTarget} 篇。`
        + "请对已有 files/hits 立刻 import_reference；不要再碎搜本地库。";
    },
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "literature", ...stopAskOpts(ctx) }),
  },
  draft: {
    kind: "draft",
    isIncomplete: (ctx) =>
      matchesIntent(
        ctx.intentKind,
        ["draft", "ap_full"],
        () => isSectionDraftGoal(ctx.goal) && !isReviewWritingGoal(ctx.goal),
      ) && !ctx.wroteOk,
    nudge: (ctx) => {
      const named = namedDraftSectionKey(ctx.goal);
      const body = named
        ? `【系统】用户点名了 ${named}，本轮尚未写回这一节。`
          + `已有正文要扩写时用 refine_content(section=${named}, persistToProject=true)；`
          + `空白节用 write_section(section=${named})。不要写其它节。`
        : "【系统】用户要写章节，但本轮尚未成功 write_section 写回。"
          + "请 write_section 写下一未写子节（多子节必须带 subsectionTitle）。";
      return withRule(body, "draft-missing-refs");
    },
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "draft", ...stopAskOpts(ctx) }),
  },
  review_write: {
    kind: "review_write",
    isIncomplete: (ctx) =>
      matchesIntent(ctx.intentKind, ["review_write"], () => isReviewWritingGoal(ctx.goal))
      && importedOk(ctx)
      && !ctx.wroteOk,
    nudge: () =>
      withRule(
        withRule(
          "【系统】本轮尚未 write_section 写回。"
            + "write_section(background 或 literature_body, subsectionTitle=蓝图下一未写子节)。",
          "review-subsection",
        ),
        "catalog-then-read",
      ),
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "review_write", ...stopAskOpts(ctx) }),
  },
  citation: {
    kind: "citation",
    isIncomplete: (ctx) =>
      matchesIntent(ctx.intentKind, ["citation"], () => isCitationCheckGoal(ctx.goal))
      && !citationCheckReportReady(ctx.observations),
    nudge: () =>
      "【系统】用户要做引用核查，但尚未成功 validate_citations。"
      + "请立刻调用 validate_citations（默认检查全文），用中文汇报硬检结果与 suspicious [n]；"
      + "不要继续逐条 read_reference。",
    stopAsk: (ctx) =>
      buildIntentStopAskUser({ kind: "citation", ...stopAskOpts(ctx) }),
  },
};

/**
 * nudge 注入优先顺序（与历史行为一致）：先 academic-paper 流程子步，再引用应用，
 * 再文献/写作/引用核查。
 */
const NUDGE_ORDER: IntentClosureKind[] = [
  "pipeline_fix",
  "pipeline_abstract",
  "pipeline_review",
  "pipeline_check",
  "citation_apply",
  "abstract_finish",
  "review_request",
  "literature",
  "draft",
  "review_write",
  "citation",
];

/**
 * 「停下问用户」优先顺序。注意与 NUDGE_ORDER 不同：文献/写作在前
 * （continue 预算用尽前先轻推 AP 流程，用尽后优先问用户文献/写作等用户驱动强意图）。
 */
const STOP_ORDER: IntentClosureKind[] = [
  "literature",
  "draft",
  "review_write",
  "pipeline_fix",
  "pipeline_abstract",
  "abstract_finish",
  "review_request",
  "pipeline_review",
  "citation_apply",
  "citation",
];

/** 意图未完成时选一条续跑 nudge（按 NUDGE_ORDER 优先级；无则 null） */
export function pickIntentNudge(ctx: IntentClosureContext): string | null {
  for (const kind of NUDGE_ORDER) {
    const entry = INTENT_CLOSURES[kind];
    if (entry.isIncomplete(ctx)) return entry.nudge(ctx);
  }
  return null;
}

/** 意图未完成时选一条「停下问用户」文案（按 STOP_ORDER 优先级；无则 null） */
export function pickIntentStopAsk(ctx: IntentClosureContext): string | null {
  for (const kind of STOP_ORDER) {
    const entry = INTENT_CLOSURES[kind];
    if (entry.isIncomplete(ctx)) return entry.stopAsk(ctx);
  }
  return null;
}
