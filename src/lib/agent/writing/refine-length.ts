/**
 * refine_content 的缩短判定与字数区间。
 * 审稿修正禁止删句；用户要求写短时要换提示，并核对区间。
 */

export interface TargetCharRange {
  min: number;
  max: number;
}

const STRONG_SHORTEN =
  /太长|太多了|过多|大幅精简|压到|缩短|更短|写短|简介一点|简介一些|写短点|过长|偏长/;
const SECTION_SHORTEN =
  /(?:本节|本章|引言|全文|稿件).{0,12}(?:简介|精简|压缩)|(?:简介|精简|压缩).{0,12}(?:本节|本章|引言|全文|稿件|\d+\s*字)/;
const EXPAND = /扩写|补强|偏薄|加长|写长/;
const SUBSECTION_SCOPE =
  /(?:^|[^\d])\d+\.\d+(?:\.\d+)?(?:\s*小?节)?|小节|子节|该段|这一段|此段|第[一二三四五六七八九十\d]+段/;
const WHOLE_SECTION_SCOPE = /本节|整节|全文|本章/;

/** 反馈是否仅针对章节内的某个小节/段落（避免把小节目标字数误当整节硬上限） */
export function isSubsectionScopedFeedback(feedback: string): boolean {
  const text = feedback.trim();
  if (!text) return false;
  return SUBSECTION_SCOPE.test(text) && !WHOLE_SECTION_SCOPE.test(text);
}

/** 反馈是在要求把本节写短，而不是扩写或只改编号。 */
export function isShortenFeedback(feedback: string): boolean {
  const text = feedback.trim();
  if (!text) return false;
  if (EXPAND.test(text) && !STRONG_SHORTEN.test(text) && !SECTION_SHORTEN.test(text)) {
    return false;
  }
  return STRONG_SHORTEN.test(text) || SECTION_SHORTEN.test(text);
}

/** 反馈是在要求把本节写长，且不是写短。 */
export function isExpandFeedback(feedback: string): boolean {
  const text = feedback.trim();
  if (!text || isShortenFeedback(text)) return false;
  return EXPAND.test(text);
}

/**
 * 从反馈里读目标字数。
 * 「900-1100 字」取闭区间；「压到 800 字」取 85%–100%。
 * 不把「比现有 2020 字」里的单个数字当成区间。
 * 同时出现全文带（如 8000–12000 字）和节带时，取 max≤5000 的节带。
 */
export function parseTargetCharRange(feedback: string): TargetCharRange | null {
  const ranges: TargetCharRange[] = [];
  const re = /(\d{2,5})\s*[-–—－~～至到]\s*(\d{2,5})\s*字/g;
  let span: RegExpExecArray | null;
  while ((span = re.exec(feedback))) {
    const min = Math.min(Number(span[1]), Number(span[2]));
    const max = Math.max(Number(span[1]), Number(span[2]));
    if (max > min) ranges.push({ min, max });
  }
  const sectional = ranges.filter((range) => range.max <= 5000);
  if (sectional.length > 0) return sectional[sectional.length - 1];
  if (ranges.length > 0) return ranges[ranges.length - 1];
  const cap = feedback.match(/(?:压到|不超过|上限|控制在|压进)\s*(\d{2,5})\s*字/);
  if (cap) {
    const max = Number(cap[1]);
    if (max > 0) return { min: Math.round(max * 0.85), max };
  }
  return null;
}

/** 有显式区间用显式；缩短但没写数字时，上限取原文 70%、下限取 40%。小节定向精简不拿小节目标当整节硬上限。 */
export function resolveTargetCharRange(
  feedback: string,
  originalLen: number,
): TargetCharRange | null {
  const parsed = parseTargetCharRange(feedback);
  if (parsed) {
    if (
      isSubsectionScopedFeedback(feedback)
      && originalLen > 0
      && parsed.max < originalLen * 0.6
    ) {
      return null;
    }
    return parsed;
  }
  if (!isShortenFeedback(feedback) || originalLen <= 0) return null;
  if (isSubsectionScopedFeedback(feedback)) return null;
  return {
    min: Math.round(originalLen * 0.4),
    max: Math.round(originalLen * 0.7),
  };
}

/** 扩写下限至少是原文；若原文已超过反馈里的区间上限，则放宽上限避免塌缩成 min–min 死区。 */
export function resolveExpandCharRange(
  feedback: string,
  originalLen: number,
): TargetCharRange | null {
  const parsed = parseTargetCharRange(feedback);
  if (parsed) {
    const min = originalLen > 0 ? Math.max(parsed.min, originalLen) : parsed.min;
    const max = parsed.max > min ? parsed.max : Math.round(min * 2.5);
    return { min, max };
  }
  if (!isExpandFeedback(feedback) || originalLen <= 0) return null;
  return {
    min: originalLen,
    max: Math.round(originalLen * 2.5),
  };
}

export function isOutsideCharRange(length: number, range: TargetCharRange): boolean {
  return length < range.min || length > range.max;
}

/**
 * 未要求缩短时，输出短于原文 40% 视为误覆盖。
 * 用户写明了目标区间时，只把低于区间下限一半的输出视为误覆盖，
 * 以便「压到原文一半以内」能够写回。
 */
export function isCollapsedRefineDraft(
  authoritativeLen: number,
  resultLen: number,
  range: TargetCharRange | null,
): boolean {
  if (authoritativeLen <= 200) return false;
  if (range) {
    const floor = Math.max(80, Math.round(range.min * 0.5));
    return resultLen < floor;
  }
  return resultLen < authoritativeLen * 0.4;
}

export type RefineLengthKind = "shorten" | "expand";

export function buildLengthRetryFeedback(
  feedback: string,
  currentChars: number,
  range: TargetCharRange,
  kind: RefineLengthKind = "shorten",
): string {
  const how =
    kind === "expand"
      ? "请补写论证层次和必要展开，保留已有 [n] 和已有数值，把全文写进该区间，不得比原文更短。"
      : "请继续删除重复铺陈和次要例子，保留论证链、已有 [n] 和已有数值，把全文压进该区间。";
  return `${feedback.trim()}\n\n【字数未达标】当前 ${currentChars} 字，目标 ${range.min}–${range.max} 字。${how}`;
}

export function lengthMissError(
  currentChars: number,
  range: TargetCharRange,
  kind: RefineLengthKind = "shorten",
): string {
  const verb = kind === "expand" ? "扩写后仍为" : "精简后仍为";
  return `${verb} ${currentChars} 字，目标 ${range.min}–${range.max} 字，未达标。`;
}

export function lengthMissSummary(
  section: string,
  currentChars: number,
  range: TargetCharRange,
  persisted: boolean,
  kind: RefineLengthKind = "shorten",
): string {
  const tone = kind === "expand" ? "仍偏薄" : "仍偏长";
  const base = `${section || "正文"}${tone}（${currentChars} 字 / 目标 ${range.min}–${range.max}）`;
  return persisted ? `${base}，已落库当前稿但未按成功收尾` : `${base}，未写回`;
}
