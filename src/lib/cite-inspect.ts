/**
 * 预览里点 [n] 弹出的引用核查：
 * - 标题/作者/期刊元信息解析（兼容 GB/T 7714 与实验室 PDF 文件名）
 * - PDF 断词/页眉清洗与 LaTeX 摘录美化
 * - 摘要结构化分句与关键发现识别
 * - 原文段落相关性筛选 & 句级精准证据高亮
 * - 完整全文阅读结构化分节
 */

import { parseLabPdfFilename } from "@/lib/lab-pdf-filename";

export function shortCiteTitle(citation: string, apiTitle?: string | null): string {
  const fromApi = apiTitle?.trim();
  if (fromApi && !fromApi.toLowerCase().endsWith(".pdf")) return fromApi;

  const lab = parseLabPdfFilename(citation);
  if (lab?.title) return lab.title;

  const journalTitle = citation.match(/\.\s+(.+?)(?:\[J\]|\[C\]|\[D\]|\[M\]|\[P\])/);
  if (journalTitle?.[1]?.trim()) return journalTitle[1].trim();
  const clipped = citation
    .replace(/^\[[\d]+\]\s*/, "")
    .replace(/\.pdf$/i, "")
    .trim();
  return clipped.length > 110 ? `${clipped.slice(0, 109)}…` : clipped;
}

export function citeYear(citation: string): string | null {
  const m = citation.match(/\b((?:19|20)\d{2})\b/);
  return m?.[1] ?? null;
}

export interface ParsedCiteMeta {
  title: string;
  authors: string | null;
  journal: string | null;
  year: string | null;
}

/** 从 GB/T 7714、实验室 PDF 文件名或常见引文字符串中解析作者、期刊、年份与标题 */
export function parseCiteMeta(citation: string, apiTitle?: string | null): ParsedCiteMeta {
  const raw = citation.replace(/^\[[\d]+\]\s*/, "").trim();

  // 优先识别实验室 PDF 命名（如 24-2024-杨佳宜-单金属...pdf）
  const lab = parseLabPdfFilename(raw);
  if (lab) {
    return {
      title: (apiTitle?.trim() && !apiTitle.toLowerCase().endsWith(".pdf") ? apiTitle.trim() : lab.title),
      authors: lab.author,
      journal: null,
      year: lab.year,
    };
  }

  const title = shortCiteTitle(citation, apiTitle);
  const year = citeYear(citation);

  let authors: string | null = null;
  let journal: string | null = null;

  const gbtMatch = raw.match(/^([^.]+?)\.\s+(.+?)\[(?:J|C|D|M|P|EB\/OL|R)\]\.\s*([^,，.]+)/i);
  if (gbtMatch) {
    const a = gbtMatch[1].trim();
    const j = gbtMatch[3].trim();
    if (a.length > 0 && a.length <= 120) authors = a;
    if (j.length > 0 && j.length <= 120 && !/^(?:19|20)\d{2}$/.test(j)) journal = j;
  } else {
    const titleIdx = title && title !== raw ? raw.indexOf(title) : -1;
    if (titleIdx > 2) {
      const before = raw.slice(0, titleIdx).replace(/[\s.]+$/, "").trim();
      if (before && before.length <= 120) authors = before;
    }
    if (titleIdx >= 0) {
      const after = raw
        .slice(titleIdx + title.length)
        .replace(/^[\s.\[\]A-Za-z/]+/, "")
        .trim();
      const firstSeg = after.split(/[,，.]/)[0]?.trim();
      if (firstSeg && firstSeg.length >= 2 && firstSeg.length <= 100 && !/^(?:19|20)\d{2}$/.test(firstSeg)) {
        journal = firstSeg;
      }
    }
  }

  return { title, authors, journal, year };
}

export function groupCiteContextsBySection(
  contexts: readonly { sectionLabel: string; snippet: string }[],
): { sectionLabel: string; snippets: string[] }[] {
  const order: string[] = [];
  const map = new Map<string, string[]>();
  for (const c of contexts) {
    const label = c.sectionLabel.trim() || "正文";
    if (!map.has(label)) {
      order.push(label);
      map.set(label, []);
    }
    map.get(label)?.push(c.snippet);
  }
  return order.map((sectionLabel) => ({
    sectionLabel,
    snippets: map.get(sectionLabel) ?? [],
  }));
}

const SUBSCRIPT_MAP: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
  "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋",
};

const SUPERSCRIPT_MAP: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻",
};

function toSubscript(s: string): string {
  return s.replace(/[0-9+-]/g, (ch) => SUBSCRIPT_MAP[ch] ?? ch);
}

function toSuperscript(s: string): string {
  return s.replace(/[0-9+-]/g, (ch) => SUPERSCRIPT_MAP[ch] ?? ch);
}

/** 清理正文摘录中的 LaTeX 源码（如 $\mathrm{ZnCl_2}$ → ZnCl₂），避免裸露公式代码 */
export function cleanLatexSnippet(text: string): string {
  if (!text) return text;
  let t = text;
  // 去掉行内/块级 $ 包裹并美化内部常见化学式与上下标
  t = t.replace(/\$\$?([^$]+?)\$\$?/g, (_m, inner: string) => {
    let s = inner;
    s = s.replace(/\\(?:mathrm|text|textbf|mathit|rm)\{([^}]*)\}/g, "$1");
    s = s.replace(/\\circ\b/g, "°");
    s = s.replace(/\\times\b/g, "×");
    s = s.replace(/\\pm\b/g, "±");
    s = s.replace(/\\mu\b/g, "μ");
    s = s.replace(/\\alpha\b/g, "α");
    s = s.replace(/\\beta\b/g, "β");
    s = s.replace(/\\gamma\b/g, "γ");
    s = s.replace(/\\le\b|\\leq\b/g, "≤");
    s = s.replace(/\\ge\b|\\geq\b/g, "≥");
    s = s.replace(/_\{([0-9+-]+)\}/g, (_u, sub: string) => toSubscript(sub));
    s = s.replace(/_([0-9])/g, (_u, sub: string) => toSubscript(sub));
    s = s.replace(/\^\{([0-9+-]+)\}/g, (_u, sup: string) => toSuperscript(sup));
    s = s.replace(/\^([0-9+-])/g, (_u, sup: string) => toSuperscript(sup));
    s = s.replace(/_\{([^}]+)\}/g, "_$1");
    s = s.replace(/[{}]/g, "");
    return s.trim();
  });
  return t.replace(/\s+/g, " ").trim();
}

/** 清洗 PDF 提取出的断词连字符、页眉噪音等，让原文真正适合阅读 */
export function cleanPdfChunkText(raw: string): string {
  if (!raw) return "";
  let t = raw.replace(/\r\n/g, "\n").replace(/\u00a0/g, " ");
  // 去掉段首常见期刊页眉（如 "J.Y. Yang et al. Energy 313 (2024) 133844"）
  t = t.replace(
    /^(?:[A-Z]\.(?:\s*[A-Z]\.)?\s+[A-Z][a-zA-Z-]+\s+et\s+al\.?\s+[^.]{2,60}\(\d{4}\)\s*\d{3,8}\s*)+/,
    "",
  );
  // 合并 PDF 换行断词：to- bacco → tobacco，cata- lytic → catalytic
  t = t.replace(/([A-Za-z]{2,})-\s+([a-z]{2,})/g, "$1$2");
  // 压缩多余空格
  t = t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return t;
}

/** 判断两段引用摘录是否高度重叠（用于左栏去重，避免当前点击句重复出现） */
export function isSnippetOverlapping(a: string, b: string): boolean {
  const normA = cleanLatexSnippet(a).replace(/^…|…$/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const normB = cleanLatexSnippet(b).replace(/^…|…$/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  const shorter = normA.length <= normB.length ? normA : normB;
  const longer = normA.length <= normB.length ? normB : normA;
  if (shorter.length >= 24 && longer.includes(shorter)) return true;
  // 取中间 40 字符片段检查是否包含
  if (shorter.length >= 48) {
    const mid = shorter.slice(Math.floor(shorter.length * 0.2), Math.floor(shorter.length * 0.75));
    if (mid.length >= 24 && longer.includes(mid)) return true;
  }
  return false;
}

/** 从点击所在的段落文本中截取包含目标引用的核心句子（便于对照核查） */
export function extractClickedSentence(paragraphText: string, citeRaw: string): string {
  const cleaned = paragraphText.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  const normalizedRaw = citeRaw.replace(/\s+/g, "");
  const escaped = normalizedRaw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const idx = cleaned.search(new RegExp(`\\[${escaped}\\]`));
  if (idx === -1) {
    return cleaned.length > 260 ? `${cleaned.slice(0, 260)}…` : cleaned;
  }

  const leftText = cleaned.slice(0, idx);
  let start = 0;
  const leftBreaks = [
    leftText.lastIndexOf("。"),
    leftText.lastIndexOf("；"),
    leftText.lastIndexOf("！"),
    leftText.lastIndexOf("？"),
    leftText.lastIndexOf(". "),
  ];
  const bestLeft = Math.max(...leftBreaks);
  if (bestLeft >= 0) {
    start = bestLeft + (cleaned[bestLeft] === "." ? 2 : 1);
  }

  const afterStart = idx + normalizedRaw.length + 2;
  const rightText = cleaned.slice(afterStart);
  const rightMatch = rightText.search(/[。；！？]|\.\s|$/);
  let end = rightMatch >= 0 ? afterStart + rightMatch + 1 : cleaned.length;
  end = Math.min(cleaned.length, end);

  let sentence = cleaned.slice(start, end).trim();
  if (sentence.length < 24 && cleaned.length > sentence.length) {
    const fallbackStart = Math.max(0, idx - 90);
    const fallbackEnd = Math.min(cleaned.length, idx + 120);
    sentence =
      (fallbackStart > 0 ? "…" : "") +
      cleaned.slice(fallbackStart, fallbackEnd).trim() +
      (fallbackEnd < cleaned.length ? "…" : "");
  } else if (sentence.length > 360) {
    const clipStart = Math.max(start, idx - 160);
    const clipEnd = Math.min(end, idx + 160);
    sentence =
      (clipStart > start ? "…" : "") +
      cleaned.slice(clipStart, clipEnd).trim() +
      (clipEnd < end ? "…" : "");
  }
  return sentence;
}

/** 判断文本是否以英文为主（用于决定是否展示“译成中文”按钮） */
export function isMostlyEnglish(text: string): boolean {
  if (!text) return false;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  return latin >= 40 && latin > cjk * 2;
}

export interface AbstractSentence {
  text: string;
  role: "finding" | "context";
}

const FINDING_EN_RE =
  /\b(results?\s+(?:showed|indicated|demonstrated|revealed|suggested|confirmed)|findings?\s+(?:showed|indicated|suggested)|significantly\s+(?:reduced|increased|decreased|improved|enhanced|inhibited|promoted|affected)|was\s+found\s+to|were\s+found\s+to|in\s+conclusion|overall|consequently|therefore|demonstrated\s+that|indicated\s+that|revealed\s+that|reduced\s+.{0,40}\s+by|increased\s+.{0,40}\s+by)\b|\d+(?:\.\d+)?\s*%|\bp\s*[<≤]\s*0\.\d+/i;

const FINDING_ZH_RE =
  /(结果表明|研究发现|结果显示|显著降低|显著提高|显著增加|显著减少|显著改善|综上所述|总体而言|结论|\d+(?:\.\d+)?\s*%)/;

/** 将长文本按完整句子拆开（保护 et al. / Fig. / e.g. 等常见缩写） */
export function splitIntoSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];

  const protectedText = cleaned.replace(
    /\b(et\s+al|e\.g|i\.e|Fig|Figs|Eq|Ref|vs|sp|spp|Dr|Prof|No|Vol|wt)\./gi,
    "$1\u0000",
  );

  const rawParts = protectedText
    .split(/(?<=[.!?。！？])\s+|(?<=[。！？])(?=[^\s])/)
    .map((s) => s.replace(/\u0000/g, ".").trim())
    .filter(Boolean);

  const merged: string[] = [];
  for (const part of rawParts) {
    if (merged.length > 0 && part.length < 20) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${part}`;
    } else {
      merged.push(part);
    }
  }
  return merged;
}

/** 将长摘要拆分为结构化句子，标出含定量数据或核心结论的“关键发现”句 */
export function splitAbstractSentences(abstract: string): AbstractSentence[] {
  return splitIntoSentences(abstract).map((text) => ({
    text,
    role: FINDING_EN_RE.test(text) || FINDING_ZH_RE.test(text) ? "finding" : "context",
  }));
}

/** 噪音段过滤：PDF 封面、版权声明、页眉、邮箱列表等 */
const NOISE_PARA_RE =
  /^(?:©|copyright|all rights reserved|issn|e-issn|received\s+\d|accepted\s+\d|available online|contents lists available|journal homepage|elsevier|springer|wiley|taylor\s*&\s*francis|corresponding author|\*?\s*e-?mail)/i;

export function extractSearchTerms(query: string): string[] {
  const terms = new Set<string>();
  const enMatches = query.match(/[A-Za-z][A-Za-z0-9/-]{1,24}|\d+(?:\.\d+)?%?/g) || [];
  const stopEn = new Set([
    "the", "and", "for", "with", "from", "that", "this", "were", "was", "are", "been",
    "have", "has", "into", "than", "their", "also", "such", "more", "most", "can", "may",
    "because", "they", "these", "those", "which", "when", "where", "while", "using", "used",
  ]);
  for (const t of enMatches) {
    const low = t.toLowerCase();
    if (stopEn.has(low)) continue;
    terms.add(low);
  }
  const zhChunks = query.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const chunk of zhChunks) {
    if (chunk.length <= 4) {
      terms.add(chunk);
    } else {
      for (let i = 0; i < chunk.length - 1; i += 2) {
        terms.add(chunk.slice(i, i + 2));
      }
    }
  }
  return [...terms].slice(0, 40);
}

function buildTermMatchers(terms: string[]) {
  return terms.map((term) => {
    const isAscii = /^[a-z0-9/-]+$/.test(term);
    if (isAscii) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return { re: new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "i"), weight: 2 };
    }
    return { literal: term, weight: 1 };
  });
}

function scoreTextByMatchers(
  text: string,
  matchers: ReturnType<typeof buildTermMatchers>,
): number {
  let score = 0;
  for (const m of matchers) {
    if ("re" in m && m.re) {
      if (m.re.test(text)) score += m.weight;
    } else if ("literal" in m && m.literal) {
      if (text.includes(m.literal)) score += m.weight;
    }
  }
  return score;
}

export interface EvidenceSentence {
  text: string;
  matched: boolean;
}

/**
 * 将一段原文拆成句子，标出最直接对应当前引用句的 1-2 句核心证据句。
 */
export function highlightEvidenceSentences(
  chunkText: string,
  query?: string | null,
): EvidenceSentence[] {
  const cleaned = cleanPdfChunkText(chunkText);
  const sentences = splitIntoSentences(cleaned);
  if (sentences.length === 0) return [];

  const terms = query?.trim() ? extractSearchTerms(query) : [];
  if (terms.length === 0) {
    return sentences.map((text, idx) => ({ text, matched: idx === 0 }));
  }

  const matchers = buildTermMatchers(terms);
  const scored = sentences.map((text, idx) => ({
    idx,
    text,
    score: scoreTextByMatchers(text, matchers),
  }));

  const maxScore = Math.max(...scored.map((s) => s.score));
  if (maxScore <= 0) {
    return sentences.map((text, idx) => ({ text, matched: idx === 0 }));
  }

  // 选中得分最高的前 2 句（要求得分 >= 最大值的 55%）
  const topIndices = new Set(
    scored
      .filter((s) => s.score >= Math.max(2, maxScore * 0.55))
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .slice(0, 2)
      .map((s) => s.idx),
  );

  return sentences.map((text, idx) => ({
    text,
    matched: topIndices.has(idx),
  }));
}

/**
 * 从知识库全文中筛选最适合核查的原文段落：
 * - 先清洗 PDF 断词/页眉噪音
 * - 过滤封面/版权/过短碎片
 * - 有 query（当前引用句）时按词项命中度排序，挑最相关的 maxChunks 段
 */
export function rankFullTextChunks(
  fullText: string,
  query?: string | null,
  maxChunks = 3,
): { content: string; relevant: boolean }[] {
  const paragraphs = fullText
    .split(/\n\n+/)
    .map((p) => cleanPdfChunkText(p))
    .filter((p) => p.length >= 45 && !NOISE_PARA_RE.test(p));

  if (paragraphs.length === 0) {
    return fullText
      .split(/\n\n+/)
      .map((p) => cleanPdfChunkText(p))
      .filter((p) => p.length > 10)
      .slice(0, maxChunks)
      .map((content) => ({ content: content.slice(0, 1200), relevant: false }));
  }

  const trimmedQuery = query?.trim() || "";
  const terms = trimmedQuery ? extractSearchTerms(trimmedQuery) : [];

  if (terms.length > 0) {
    const matchers = buildTermMatchers(terms);
    const scored = paragraphs.map((p, idx) => {
      let score = scoreTextByMatchers(p, matchers);
      if (p.length > 1800) score *= 0.6;
      return { content: p, score, idx };
    });

    const hits = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.idx - b.idx);
    if (hits.length > 0) {
      return hits.slice(0, maxChunks).map((h) => ({
        content: h.content.slice(0, 1200),
        relevant: true,
      }));
    }
  }

  return paragraphs.slice(0, maxChunks).map((content) => ({
    content: content.slice(0, 1200),
    relevant: false,
  }));
}

export interface FullTextParagraph {
  id: number;
  heading: string | null;
  content: string;
}

const SECTION_HEADING_RE =
  /^((?:[1-9](?:\.\d{1,2})?\.?\s+)?(?:Abstract|Introduction|Materials?\s+and\s+methods?|Experimental|Methodology|Results?(?:\s+and\s+discussion)?|Discussion|Conclusions?|Acknowledgements?|References|摘要|引言|绪论|材料与方法|实验部分|结果与分析|结果与讨论|讨论|结论|参考文献))\b/i;

/** 将知识库完整全文清洗并切分为带章节标签的段落列表（供弹窗「完整全文」阅读页使用） */
export function parseFullTextParagraphs(fullText: string, maxParagraphs = 120): FullTextParagraph[] {
  const rawList = fullText
    .split(/\n\n+/)
    .map((p) => cleanPdfChunkText(p))
    .filter((p) => p.length >= 25 && !NOISE_PARA_RE.test(p));

  const out: FullTextParagraph[] = [];
  for (let i = 0; i < Math.min(rawList.length, maxParagraphs); i++) {
    const content = rawList[i];
    const m = content.match(SECTION_HEADING_RE);
    out.push({
      id: i,
      heading: m?.[1]?.trim() ?? null,
      content,
    });
  }
  return out;
}
