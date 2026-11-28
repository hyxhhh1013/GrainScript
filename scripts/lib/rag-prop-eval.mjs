/** RAG 评测指标库：Recall@K、MRR@K、nDCG@K 与延迟分布汇总。 */

function normSource(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^doi:/, "");
}

function sourceMatches(hitNorm, needleNorm) {
  return hitNorm === needleNorm || hitNorm.endsWith(`/${needleNorm}`) || hitNorm.endsWith(needleNorm);
}

/** 返回期望来源在 rankedSources 前 k 位中的首个命中名次（1-based），未命中返回 -1。 */
export function firstHitRank(expectSources, rankedSources, k = 10) {
  const top = (rankedSources || []).slice(0, k).map(normSource).filter(Boolean);
  const needles = (expectSources || []).map(normSource).filter(Boolean);
  if (top.length === 0 || needles.length === 0) return -1;
  for (let i = 0; i < top.length; i++) {
    const hit = top[i];
    if (needles.some((needle) => sourceMatches(hit, needle))) {
      return i + 1;
    }
  }
  return -1;
}

export function sourceInTop10(expectSources, rankedSources) {
  return firstHitRank(expectSources, rankedSources, 10) > 0;
}

/** @param {{ expectSources: string[], rankedSources: string[] }[]} cases */
export function recallAtK(cases, k = 10) {
  if (!cases?.length) return 0;
  const hits = cases.filter((row) => firstHitRank(row.expectSources, row.rankedSources, k) > 0).length;
  return hits / cases.length;
}

/** @param {{ expectSources: string[], rankedSources: string[] }[]} cases */
export function recallAt10(cases) {
  return recallAtK(cases, 10);
}

/** @param {{ expectSources: string[], rankedSources: string[] }[]} cases */
export function mrrAtK(cases, k = 10) {
  if (!cases?.length) return 0;
  let sum = 0;
  for (const row of cases) {
    const rank = firstHitRank(row.expectSources, row.rankedSources, k);
    if (rank > 0) sum += 1 / rank;
  }
  return sum / cases.length;
}

/** 二元相关性 nDCG@K */
export function ndcgAtK(cases, k = 10) {
  if (!cases?.length) return 0;
  let total = 0;
  for (const row of cases) {
    const top = (row.rankedSources || []).slice(0, k).map(normSource).filter(Boolean);
    const needles = (row.expectSources || []).map(normSource).filter(Boolean);
    if (needles.length === 0) continue;
    let dcg = 0;
    const matchedNeedles = new Set();
    for (let i = 0; i < top.length; i++) {
      const hit = top[i];
      const match = needles.find((n) => !matchedNeedles.has(n) && sourceMatches(hit, n));
      if (match) {
        matchedNeedles.add(match);
        dcg += 1 / Math.log2(i + 2);
      }
    }
    const idealCount = Math.min(needles.length, k);
    let idcg = 0;
    for (let i = 0; i < idealCount; i++) {
      idcg += 1 / Math.log2(i + 2);
    }
    if (idcg > 0) total += dcg / idcg;
  }
  return total / cases.length;
}

/** 汇总单题耗时分布（区分首查冷启动与后续热查 P50/P95/Max） */
export function summarizeLatency(timesMs) {
  const valid = (timesMs || []).filter((n) => typeof n === "number" && Number.isFinite(n) && n >= 0);
  if (valid.length === 0) {
    return { firstCold: 0, warmAvg: 0, warmP50: 0, warmP95: 0, warmMax: 0 };
  }
  const firstCold = Math.round(valid[0]);
  const warm = (valid.length > 1 ? valid.slice(1) : valid).slice().sort((a, b) => a - b);
  const avg = Math.round(warm.reduce((s, v) => s + v, 0) / warm.length);
  const pct = (p) => Math.round(warm[Math.min(warm.length - 1, Math.floor((warm.length - 1) * p))] ?? 0);
  return {
    firstCold,
    warmAvg: avg,
    warmP50: pct(0.5),
    warmP95: pct(0.95),
    warmMax: Math.round(warm[warm.length - 1]),
  };
}

/** 一站式汇总 Recall@1/3/5/10、MRR@10、nDCG@10、延迟与未命中列表 */
export function evaluateRagCases(cases, timesMs = []) {
  const total = cases?.length ?? 0;
  const round3 = (v) => Math.round(v * 1000) / 1000;
  const misses = [];
  for (let i = 0; i < total; i++) {
    const row = cases[i];
    const rank = firstHitRank(row.expectSources, row.rankedSources, 10);
    if (rank < 0) {
      misses.push({
        index: i + 1,
        ...(row.note ? { note: row.note } : {}),
        ...(row.query ? { query: String(row.query).slice(0, 48) } : {}),
        expectSources: row.expectSources,
        top3: (row.rankedSources || []).slice(0, 3),
      });
    }
  }
  return {
    queries: total,
    recallAt1: round3(recallAtK(cases, 1)),
    recallAt3: round3(recallAtK(cases, 3)),
    recallAt5: round3(recallAtK(cases, 5)),
    recallAt10: round3(recallAtK(cases, 10)),
    mrrAt10: round3(mrrAtK(cases, 10)),
    ndcgAt10: round3(ndcgAtK(cases, 10)),
    latencyMs: summarizeLatency(timesMs),
    missCount: misses.length,
    misses,
  };
}
