/**
 * 结果章数字对账：正文里精确到小数的新数必须能对上 dataClaims。
 * 「约 / 数量级 / 左右」灰区不拦。
 */

import type { EvidenceClaim } from "@/contracts/data-source";

const DECIMAL_RE = /(?<![.\d])(\d+\.\d+)(?!\d)/g;
const HEDGE_RE = /约|大约|近|左右|数量级|~|≈/;
/** 图/表号、p 值、相关系数：不是新编造的试验结果 */
const STRUCTURAL_NUMBER_RE =
  /图\s*|表\s*|Fig(?:ure)?\.?\s*|Tab(?:le)?\.?\s*|式\s*|附录|[Pp]\s*[=<>＜＞≤≥]|[Rr]²|[Rr]\s*=/;
/** 化学式系数前的元素符号，如 Ba0.79 */
const FORMULA_PREFIX = /[A-Za-z\u0370-\u03FF]/;
const RADIUS_RE = /半径|Å|Å|CN\s*=/;
const UNIT_AFTER =
  /^\s*(?:%|％|eV|keV|nm|mm|cm|µm|μm|um|ms|μs|µs|us|mA|mW|℃|°C|wt%|at%|mol|g(?:\s|\/|$|[^a-zA-Z]))/;
const CLAUSE_BREAK_RE = /[，。；！？\n]/;
const INLINE_REF_RE = /\[\d+(?:\s*[,，、\-–—]\s*\d+)*\]/;
const OWN_STUDY_RE = /本试验|本研究|本实验|本文/;

function isLiteratureCitedClause(text: string, start: number, raw: string): boolean {
  let left = start;
  while (left > 0 && !CLAUSE_BREAK_RE.test(text[left - 1])) left -= 1;
  let right = start + raw.length;
  while (right < text.length && !CLAUSE_BREAK_RE.test(text[right])) right += 1;
  const clause = text.slice(left, right);
  if (!INLINE_REF_RE.test(clause)) return false;
  return !OWN_STUDY_RE.test(clause);
}

function skipNonMeasurement(text: string, start: number, raw: string): boolean {
  const prev = text[start - 1] ?? "";
  if (FORMULA_PREFIX.test(prev)) return true;
  if (isLiteratureCitedClause(text, start, raw)) return true;
  const before = text.slice(Math.max(0, start - 12), start);
  const after = text.slice(start + raw.length, start + raw.length + 12);
  if (RADIUS_RE.test(before + after)) return true;
  if (!/^[1-9]\.\d$/.test(raw) || UNIT_AFTER.test(after)) return false;
  if (/节|章|Section|subsection/.test(before.slice(-8) + after.slice(0, 6))) return true;
  if (start === 0 || text[start - 1] === "\n") return true;
  return /[（(]\s*$/.test(before) && /^\s*[）)]/.test(after);
}

export interface ResultNumberHit {
  raw: string;
  value: number;
  index: number;
}

export interface ResultsNumberReconcileFail {
  ok: false;
  offenders: ResultNumberHit[];
  message: string;
}

export interface ResultsNumberReconcilePass {
  ok: true;
}

export type ResultsNumberReconcileResult =
  | ResultsNumberReconcilePass
  | ResultsNumberReconcileFail;

export function extractPreciseResultNumbers(text: string): ResultNumberHit[] {
  const hits: ResultNumberHit[] = [];
  const re = new RegExp(DECIMAL_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[1];
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    const start = m.index;
    const window = text.slice(Math.max(0, start - 8), start + raw.length + 8);
    if (HEDGE_RE.test(window) || STRUCTURAL_NUMBER_RE.test(window)) continue;
    if (skipNonMeasurement(text, start, raw)) continue;
    hits.push({ raw, value, index: start });
  }
  return hits;
}

function claimNumericValues(claim: EvidenceClaim): { value: number; tolerance: number }[] {
  const out: { value: number; tolerance: number }[] = [];
  const tol = typeof claim.tolerance === "number" && claim.tolerance > 0 ? claim.tolerance : 5;
  for (const v of Object.values(claim.values ?? {})) {
    if (typeof v === "number" && Number.isFinite(v)) {
      out.push({ value: v, tolerance: tol });
    } else if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) {
      out.push({ value: Number(v), tolerance: tol });
    }
  }
  if (typeof claim.pValue === "number" && Number.isFinite(claim.pValue)) {
    out.push({ value: claim.pValue, tolerance: tol });
  }
  return out;
}

function relTolerance(tolerance: number): number {
  return tolerance > 1 ? tolerance / 100 : tolerance;
}

export function numberMatchesClaims(
  value: number,
  claims: EvidenceClaim[],
): boolean {
  for (const claim of claims) {
    const nums = claimNumericValues(claim);
    for (const allowed of nums) {
      const rel = relTolerance(allowed.tolerance);
      const absTol = Math.max(Math.abs(allowed.value) * rel, 1e-6);
      if (Math.abs(value - allowed.value) <= absTol) return true;
    }
    // 允许同一条数据声明内两数值的直接差值（如“下降 12.6 个百分点”、“波动不超过 4.7”）
    for (let i = 0; i < nums.length; i += 1) {
      for (let j = i + 1; j < nums.length; j += 1) {
        const diff = Math.abs(nums[i].value - nums[j].value);
        if (diff <= 0) continue;
        const rel = relTolerance(nums[i].tolerance);
        const absTol = Math.max(diff * rel, 0.02);
        if (Math.abs(value - diff) <= absTol) return true;
      }
    }
  }
  // 允许相同单位（如均为 %）的跨声明差值对比（如全氮保留率 51.3% 与产率 34.2% 的差值 17.1 个百分点）
  const byUnit = new Map<string, { value: number; tolerance: number }[]>();
  for (const claim of claims) {
    const u = claim.unit?.trim();
    if (!u) continue;
    const list = byUnit.get(u) ?? [];
    list.push(...claimNumericValues(claim));
    byUnit.set(u, list);
  }
  for (const list of byUnit.values()) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const diff = Math.abs(list[i].value - list[j].value);
        if (diff <= 0) continue;
        const rel = relTolerance(list[i].tolerance);
        const absTol = Math.max(diff * rel, 0.02);
        if (Math.abs(value - diff) <= absTol) return true;
      }
    }
  }
  return false;
}

export function reconcileResultsNumbers(
  text: string,
  claims: EvidenceClaim[],
): ResultsNumberReconcileResult {
  const numerics = claims.flatMap(claimNumericValues);
  if (numerics.length === 0) return { ok: true };

  const hits = extractPreciseResultNumbers(text);
  const offenders = hits.filter((h) => !numberMatchesClaims(h.value, claims));
  if (offenders.length === 0) return { ok: true };

  const listed = [...new Set(offenders.map((o) => o.raw))].join("、");
  return {
    ok: false,
    offenders,
    message:
      `结果章出现未在数据声明中的精确数字：${listed}。`
      + "请只写 dataClaims 里有的数，或先 ingest 更新声明；约/数量级表述可不改。",
  };
}
