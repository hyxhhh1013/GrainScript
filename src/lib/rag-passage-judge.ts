import { callAINonStreaming } from "@/lib/ai";
import { buildRagSearchTerms } from "@/lib/rag-query-expand";
import { cjkPhraseHits, extractCjkPhrases } from "@/lib/rag-rank";
import { splitSentences } from "../../scripts/lib/sentences.mjs";

export type PassageVerdict = "support" | "contradict" | "neutral";

export interface PassageJudgeResult {
  index: number;
  verdict: PassageVerdict;
}

export type PassageJudgeFn = (
  claim: string,
  passages: string[],
) => Promise<PassageJudgeResult[]>;

const VERDICT_RANK: Readonly<Record<PassageVerdict, number>> = {
  support: 0,
  neutral: 1,
  contradict: 2,
};

const QUANT_PATTERN =
  /\d+(?:\.\d+)?\s*(?:%|‰|mg|g|kg|℃|°C|K|nm|μm|mm|cm|mol|mmol|L|mL|h|min|s|d|wt%|vol%|J\/g|kJ|MPa|GPa|倍)/i;

/**
 * 从千字 chunk 中动态抽取最匹配主张的核心证据句（纯本地 CPU，<1ms，不改变磁盘索引）。
 * 替代过去无脑截取段首 slice(0, 180) 漏掉段中核心数据句的问题。
 */
export function extractBestEvidenceSentence(
  content: string,
  claims: string[],
  maxLen = 220,
): string {
  const clean = (content || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const claimBlob = claims.map((c) => c.trim()).filter(Boolean).join(" ");
  if (!claimBlob) return clean.slice(0, maxLen);

  const sentences = splitSentences(clean).filter((s) => s.length >= 6);
  if (sentences.length <= 1) return clean.slice(0, maxLen);

  const phrases = extractCjkPhrases(claimBlob, 6);
  const terms = buildRagSearchTerms(claimBlob).filter((t) => t.length >= 2);
  if (phrases.length === 0 && terms.length === 0) return clean.slice(0, maxLen);

  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < sentences.length; i++) {
    const sent = sentences[i]!;
    const lower = sent.toLowerCase();
    let score = cjkPhraseHits(sent, phrases) * 5;
    for (const t of terms) {
      if (lower.includes(t)) score += t.length >= 3 ? 2.5 : 1.5;
    }
    if (score > 0 && QUANT_PATTERN.test(sent)) {
      score += 1.5;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestScore <= 0) return clean.slice(0, maxLen);

  let picked = sentences[bestIdx]!;
  if (picked.length < maxLen * 0.55 && bestIdx + 1 < sentences.length) {
    const next = sentences[bestIdx + 1]!;
    if (picked.length + 1 + next.length <= maxLen) {
      picked = `${picked} ${next}`;
    }
  }
  return picked.slice(0, maxLen);
}

/**
 * 归一化并按 support → neutral → contradict 稳定排序；contradict 绝不删除。
 */
export function orderJudgeResults(
  rawResults: PassageJudgeResult[],
  totalCount: number,
): PassageJudgeResult[] {
  const seen = new Set<number>();
  const valid: Array<{ index: number; verdict: PassageVerdict; order: number }> = [];

  rawResults.forEach((item, orderIdx) => {
    const idx = item.index;
    if (
      typeof idx !== "number"
      || !Number.isInteger(idx)
      || idx < 0
      || idx >= totalCount
      || seen.has(idx)
    ) {
      return;
    }
    const v: PassageVerdict =
      item.verdict === "support" || item.verdict === "contradict" || item.verdict === "neutral"
        ? item.verdict
        : "neutral";
    seen.add(idx);
    valid.push({ index: idx, verdict: v, order: orderIdx });
  });

  for (let i = 0; i < totalCount; i++) {
    if (!seen.has(i)) {
      valid.push({ index: i, verdict: "neutral", order: totalCount + i });
    }
  }

  valid.sort(
    (a, b) => VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict] || a.order - b.order,
  );
  return valid.map(({ index, verdict }) => ({ index, verdict }));
}

/**
 * 解析 LLM 输出的 JSON 判定结果（兼容 `[{"index":0,"verdict":"support"}]` 或 `[{"i":0,"v":"support"}]` 及纯编号数组回退）。
 */
export function parsePassageJudgeResponse(
  raw: string,
  totalCount: number,
): PassageJudgeResult[] | null {
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const mapped: PassageJudgeResult[] = [];
    for (const item of parsed) {
      if (typeof item === "number" && Number.isInteger(item)) {
        mapped.push({ index: item, verdict: "support" });
      } else if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const idx = Number(rec.index ?? rec.i);
        const rawV = String(rec.verdict ?? rec.v ?? "neutral").trim().toLowerCase();
        const verdict: PassageVerdict =
          rawV === "support" || rawV === "contradict" || rawV === "neutral"
            ? rawV
            : "neutral";
        if (Number.isInteger(idx)) {
          mapped.push({ index: idx, verdict });
        }
      }
    }
    if (mapped.length === 0) return null;
    return orderJudgeResults(mapped, totalCount);
  } catch {
    return null;
  }
}

const PASSAGE_JUDGE_SYSTEM = [
  "你是农业与材料科研检索出口的证据判定器。给定本节待写的「主张」和检索召回的「候选文献证据句」，判断每条候选与主张的关系，并按相关度从高到低输出 JSON 数组。",
  "verdict 取值：",
  '- "support"：直接支撑主张的事实、机制或数据；',
  '- "contradict"：与主张结论相反或明确否定（不要丢弃，必须保留并标为 contradict）；',
  '- "neutral"：一般背景或仅部分擦边。',
  '只输出 JSON 数组，不要任何解释。格式：[{"index":2,"verdict":"support"},{"index":0,"verdict":"contradict"}]',
].join("\n");

/**
 * PROP-60：对候选文献片段做单次支撑/矛盾判定并按 support → neutral → contradict 排序。
 */
export async function judgePassages(
  claim: string,
  passages: string[],
  judgeImpl?: PassageJudgeFn,
): Promise<PassageJudgeResult[]> {
  if (passages.length === 0) return [];
  if (judgeImpl) {
    const res = await judgeImpl(claim, passages);
    return orderJudgeResults(res, passages.length);
  }

  const lines = passages.map((p, i) => `[${i}] ${p}`);
  const raw = await callAINonStreaming({
    provider: "deepseek",
    timeoutMs: 3_500,
    retries: 0,
    disableThinking: true,
    temperature: 0,
    messages: [
      { role: "system", content: PASSAGE_JUDGE_SYSTEM },
      {
        role: "user",
        content: `主张：\n${claim}\n\n候选片段：\n${lines.join("\n")}`,
      },
    ],
  });

  const parsed = parsePassageJudgeResponse(raw, passages.length);
  if (!parsed) {
    return passages.map((_, index) => ({ index, verdict: "neutral" }));
  }
  return parsed;
}
