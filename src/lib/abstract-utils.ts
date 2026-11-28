/**
 * 摘要写作工具：摘要一般不放文内引用，且应基于已完成正文撰写。
 */

/**
 * 去掉内部数据证据标签（仅用于内部核查，不得留在成稿正文/预览/阅读桌）：
 * - [D1-C1] / [D1-C1, D1-C3] / 【D1-C1】
 * - [D-wheat_biochar_yield_csv-C36]
 * - 裸露的 D-wheat_biochar_yield_csv-C73$$D-wheat_biochar_yield_csv-C70
 */
const DATA_CLAIM_ID = String.raw`D(?:[0-9]+|-[A-Za-z0-9_]+)-C\d+`;
const DATA_CLAIM_TAG_RE = new RegExp(
  String.raw`[ \t]*[\[［【]\s*${DATA_CLAIM_ID}(?:\s*(?:[,，、;；\-–—]|\$\$)\s*${DATA_CLAIM_ID})*\s*[\]］】]`,
  "gi",
);
const BARE_DATA_CLAIM_RE = new RegExp(
  String.raw`[ \t]*\b${DATA_CLAIM_ID}(?:\s*\$\$\s*${DATA_CLAIM_ID})*\b`,
  "gi",
);

export function stripDataClaimTags(text: string): string {
  if (!text) return text;
  return text
    .replace(DATA_CLAIM_TAG_RE, "")
    .replace(BARE_DATA_CLAIM_RE, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([，。；、,.!?）)])/g, "$1")
    .trim();
}

/** 去掉正文型 [n] / [n,m] / [n-m] 引用标记及内部数据证据标签 [D1-C1] */
export function stripInlineCitations(text: string): string {
  return stripDataClaimTags(text)
    .replace(/\[\d+(?:\s*[,，、\-–—]\s*\d+)*\]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([，。；、,.!?])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/（\s*）/g, "")
    .trim();
}

/** 除摘要外正文是否具备可注入的实质内容 */
export function hasSubstantialBodySections(
  sections: Record<string, string> | undefined | null,
): boolean {
  if (!sections) return false;
  return Object.entries(sections).some(([key, content]) => {
    if (key === "abstract") return false;
    return (content || "").replace(/\s+/g, "").length >= 80;
  });
}

/** 拼装供摘要写作注入的全文（截断过长章节） */
export function buildAbstractSourceBody(
  sections: Record<string, string> | undefined | null,
  maxPerSection = 2500,
): string {
  if (!sections) return "";
  const parts: string[] = [];
  for (const [key, content] of Object.entries(sections)) {
    if (key === "abstract") continue;
    const text = (content || "").trim();
    if (!text) continue;
    const clipped =
      text.length > maxPerSection ? `${text.slice(0, maxPerSection)}…` : text;
    parts.push(`【${key}】\n${clipped}`);
  }
  return parts.join("\n\n");
}
