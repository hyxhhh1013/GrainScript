/**
 * 质量评测 LLM-judge（W3-AP-QUALITY-JUDGE）。
 *
 * 只给 `eval:quality` / 脚本用：对照确定性四维，看「改完变没变好」。
 * 禁止从 write_section / toolsNode 热路径调用。
 *
 * judge 可注入：测试传 fake；生产 `createLLMQualityJudge()` 用 verifier 角色。
 * 无 key / 超时 / 解析失败 → skipped，不把 CI 打红。
 */

import { callAINonStreaming } from "@/lib/ai";
import { getAgentModelConfig } from "@/lib/models";
import type {
  QualityEvalInput,
  QualityLlmDimensionKey,
  QualityLlmDimensionScore,
  QualityLlmReport,
  QualityPairwiseDimResult,
  QualityPairwiseReport,
  QualityPairwiseWinner,
  QualityPaperJudge,
  QualityRubricDimensionKey,
  QualityRubricDimensionScore,
  QualityRubricReport,
} from "./types";

const LLM_KEYS: readonly QualityLlmDimensionKey[] = [
  "citation_support",
  "data_conclusion",
  "overclaim",
  "coherence",
];

export const QUALITY_LLM_LABELS: Record<QualityLlmDimensionKey, string> = {
  citation_support: "引用支撑",
  data_conclusion: "数据-结论",
  overclaim: "过度声称",
  coherence: "连贯",
};

const MAX_SECTION_CHARS = 1200;
const MAX_REF_CHARS = 400;
const MAX_REFS = 8;

const JUDGE_SYSTEM = [
  "你是学术论文质量评审（verifier）。只根据给定正文与题录打分，不要编造未出现的数据。",
  "只输出一个 JSON 对象，不要 markdown 围栏，不要解释。",
  "四个维度各给 0-100 整数分和一句中文 comment：",
  "citation_support：正文 [n] 是否被对应文献题录/摘要支撑，有无张冠李戴或越界。",
  "data_conclusion：结果中的数字/现象是否在结论/讨论中被回扣，有无数据-结论脱节。",
  "overclaim：结论语气是否克制（首创/完全解决/显著优于 等是否有依据）。",
  "coherence：章节之间是否连贯（方法→结果→讨论），有无自相矛盾。",
  '格式：{"citation_support":{"score":0,"comment":"..."},"data_conclusion":{"score":0,"comment":"..."},"overclaim":{"score":0,"comment":"..."},"coherence":{"score":0,"comment":"..."}}',
].join("\n");

function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max)}…`;
}

export function formatPaperForJudge(input: QualityEvalInput): string {
  const title = input.title?.trim() || "（无标题）";
  const sections = input.sections
    .map((s) => `## ${s.title || s.key}\n${clip(s.content, MAX_SECTION_CHARS)}`)
    .join("\n\n");
  const refs = input.references.slice(0, MAX_REFS).map((r) => {
    const abs = clip(r.abstract || r.content || "", MAX_REF_CHARS);
    return `[${r.index}] ${r.title || ""} ${abs}`.trim();
  });
  return `标题：${title}\n\n${sections}\n\n参考文献：\n${refs.join("\n") || "（无）"}`;
}

function clampScore(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, v));
}

function emptySkipped(reason: string): QualityLlmReport {
  return {
    dimensions: [],
    overallScore: 0,
    skipped: true,
    skipReason: reason,
  };
}

/** 从 LLM 文本容错解析四维 JSON；失败返回 skipped。 */
export function parseQualityLlmJson(text: string): QualityLlmReport {
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first < 0 || last <= first) {
    return emptySkipped("LLM 输出无法解析为 JSON 对象");
  }
  try {
    const raw = JSON.parse(text.slice(first, last + 1)) as Record<string, unknown>;
    const dimensions: QualityLlmDimensionScore[] = [];
    for (const key of LLM_KEYS) {
      const block = raw[key];
      const rec =
        block && typeof block === "object"
          ? (block as Record<string, unknown>)
          : {};
      dimensions.push({
        key,
        label: QUALITY_LLM_LABELS[key],
        score: clampScore(rec.score ?? raw[`${key}_score`]),
        comment: typeof rec.comment === "string" ? rec.comment.trim() : "",
      });
    }
    const overallScore = Math.round(
      dimensions.reduce((sum, d) => sum + d.score, 0) / dimensions.length,
    );
    return { dimensions, overallScore, skipped: false };
  } catch {
    return emptySkipped("LLM 输出 JSON 非法");
  }
}

export function createLLMQualityJudge(): QualityPaperJudge {
  return async (input: QualityEvalInput): Promise<QualityLlmReport> => {
    const { provider, keyError } = getAgentModelConfig("verifier");
    if (keyError) {
      return emptySkipped(keyError);
    }
    const text = await callAINonStreaming({
      provider,
      messages: [
        { role: "system", content: JUDGE_SYSTEM },
        { role: "user", content: formatPaperForJudge(input) },
      ],
      temperature: 0,
    });
    return parseQualityLlmJson(text);
  };
}

/**
 * 跑 LLM-judge。未注入 judge 时走 verifier。
 * 任何抛错（无 key / 超时）都 skipped，不把调用方打红。
 */
export async function evaluateQualityLlm(
  input: QualityEvalInput,
  judge?: QualityPaperJudge,
): Promise<QualityLlmReport> {
  try {
    const run = judge ?? createLLMQualityJudge();
    return await run(input);
  } catch (err) {
    const message = err instanceof Error ? err.message : "LLM judge 调用失败";
    return emptySkipped(message);
  }
}

// ============================================================================
// 6 维锚定 Rubric（1-5 分） + 成对盲评 Pairwise A/B
// ============================================================================

const RUBRIC_KEYS: readonly QualityRubricDimensionKey[] = [
  "grounding_fidelity",
  "citation_relevance",
  "section_convention",
  "argument_depth",
  "tone_restraint",
  "coherence_polish",
];

export const QUALITY_RUBRIC_LABELS: Record<QualityRubricDimensionKey, string> = {
  grounding_fidelity: "事实与参数保真",
  citation_relevance: "引用贴题度",
  section_convention: "章节体例合规",
  argument_depth: "论证与综合深度",
  tone_restraint: "语气克制",
  coherence_polish: "连贯与可读性",
};

const RUBRIC_MAX_SECTION_CHARS = 4500;
const RUBRIC_MAX_REF_CHARS = 500;
const RUBRIC_MAX_REFS = 24;

const RUBRIC_SYSTEM = [
  "你是严格的农业科研期刊审稿专家。只根据给定约束、数据声明、正文与参考文献打分，严禁给礼貌分。",
  "只输出一个 JSON 对象，不要 markdown 围栏，不要多余解释。",
  "六个维度各给 1-5 整数分（1=明显不合格, 2=有严重瑕疵, 3=可用但有瑕疵, 4=良好, 5=投稿级）及一句 15-40 字具体证据 comment：",
  "1) grounding_fidelity（事实与参数保真）：1=捏造试验数据或凭空编造未提供的仪器厂商/尺寸/采样地/软件版本；3=偶有常规细节补全但无冲突；5=严守给定数据与约束，未给参数不脑补。",
  "2) citation_relevance（引用贴题度）：1=跨领域硬凑文献或张冠李戴；3=主题大致相关但个别支撑外延；5=每处 [n] 精准对应题录/摘要核心结论（若本节无须引用如纯摘要/结论，无违规引用给 5）。",
  "3) section_convention（章节体例合规）：1=结论放长表/新文献、综述写成试验、摘要带 [n] 或残留 [D1-C1] 内部标签；3=篇幅略超或轻度混写；5=严格符合该章节学术体例与篇幅。",
  "4) argument_depth（论证与综合深度）：1=流水账罗列或空洞套话；3=有基本逻辑但机理/对比偏浅；5=有清晰对比、机理解释或跨文献综合脉络。",
  "5) tone_restraint（语气克制）：1=多处无依据绝对化宣称；3=偶有偏强形容词；5=全程审慎、交代边界与局限。",
  "6) coherence_polish（连贯与可读性）：1=前后脱节或残留脏标记；3=局部过渡生硬；5=衔接自然、术语与公式规范。",
  '格式：{"grounding_fidelity":{"score":1,"comment":"..."},"citation_relevance":{"score":1,"comment":"..."},"section_convention":{"score":1,"comment":"..."},"argument_depth":{"score":1,"comment":"..."},"tone_restraint":{"score":1,"comment":"..."},"coherence_polish":{"score":1,"comment":"..."}}',
].join("\n");

export function formatPaperForRubricJudge(input: QualityEvalInput): string {
  const title = input.title?.trim() || "（无标题）";
  const parts: string[] = [`标题：${title}`];
  if (input.constraintsNote?.trim()) {
    parts.push(`【给定条件与约束（严禁超出此范围编造参数）】\n${input.constraintsNote.trim()}`);
  }
  if (input.dataClaims && input.dataClaims.length > 0) {
    const claimsText = input.dataClaims
      .map((c) => `- ${c.id}: ${c.text}`)
      .join("\n");
    parts.push(`【给定试验数据声明】\n${claimsText}`);
  }
  const sections = input.sections
    .map((s) => `## ${s.title || s.key}\n${clip(s.content, RUBRIC_MAX_SECTION_CHARS)}`)
    .join("\n\n");
  parts.push(`【待评正文】\n${sections}`);
  const refs = input.references.slice(0, RUBRIC_MAX_REFS).map((r) => {
    const abs = clip(r.abstract || r.content || "", RUBRIC_MAX_REF_CHARS);
    return `[${r.index}] ${r.title || ""} ${abs}`.trim();
  });
  parts.push(`【参考文献】\n${refs.join("\n") || "（无）"}`);
  return parts.join("\n\n");
}

function clampRubricScore(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return 1;
  return Math.max(1, Math.min(5, v));
}

function emptyRubricSkipped(reason: string): QualityRubricReport {
  return { dimensions: [], meanScore: 0, skipped: true, skipReason: reason };
}

function sanitizeJsonSlice(slice: string): string {
  return slice
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/[\u201c\u201d]/g, "「")
    .replace(/\r?\n/g, " ");
}

export function parseQualityRubricJson(text: string): QualityRubricReport {
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first < 0 || last <= first) {
    return emptyRubricSkipped("Rubric LLM 输出无法解析为 JSON 对象");
  }
  const slice = text.slice(first, last + 1);
  let raw: Record<string, unknown> | null = null;
  try {
    raw = JSON.parse(slice) as Record<string, unknown>;
  } catch {
    try {
      raw = JSON.parse(sanitizeJsonSlice(slice)) as Record<string, unknown>;
    } catch {
      raw = null;
    }
  }
  if (raw) {
    const dimensions: QualityRubricDimensionScore[] = [];
    for (const key of RUBRIC_KEYS) {
      const block = raw[key];
      const rec =
        block && typeof block === "object"
          ? (block as Record<string, unknown>)
          : {};
      dimensions.push({
        key,
        label: QUALITY_RUBRIC_LABELS[key],
        score: clampRubricScore(rec.score ?? raw[`${key}_score`]),
        comment: typeof rec.comment === "string" ? rec.comment.trim() : "",
      });
    }
    const meanScore = Number(
      (dimensions.reduce((s, d) => s + d.score, 0) / dimensions.length).toFixed(2),
    );
    return { dimensions, meanScore, skipped: false };
  }
  // 容错回退：模型 comment 中含未转义双引号时，逐维正则提取 score
  const fallbackDims: QualityRubricDimensionScore[] = [];
  for (const key of RUBRIC_KEYS) {
    const m = slice.match(new RegExp(`"${key}"\\s*:\\s*\\{[^}]*?"score"\\s*:\\s*(\\d)`));
    if (!m) return emptyRubricSkipped("Rubric LLM 输出 JSON 非法");
    const cm = slice.match(
      new RegExp(`"${key}"\\s*:\\s*\\{[^}]*?"comment"\\s*:\\s*"([^"\\n]{1,120})`),
    );
    fallbackDims.push({
      key,
      label: QUALITY_RUBRIC_LABELS[key],
      score: clampRubricScore(m[1]),
      comment: cm ? cm[1].trim() : "",
    });
  }
  const meanScore = Number(
    (fallbackDims.reduce((s, d) => s + d.score, 0) / fallbackDims.length).toFixed(2),
  );
  return { dimensions: fallbackDims, meanScore, skipped: false };
}

export type QualityRubricJudge = (input: QualityEvalInput) => Promise<QualityRubricReport>;

export function createRubricQualityJudge(): QualityRubricJudge {
  return async (input: QualityEvalInput): Promise<QualityRubricReport> => {
    const { provider, keyError } = getAgentModelConfig("verifier");
    if (keyError) return emptyRubricSkipped(keyError);
    const text = await callAINonStreaming({
      provider,
      messages: [
        { role: "system", content: RUBRIC_SYSTEM },
        { role: "user", content: formatPaperForRubricJudge(input) },
      ],
      temperature: 0,
    });
    return parseQualityRubricJson(text);
  };
}

export async function evaluateQualityRubric(
  input: QualityEvalInput,
  judge?: QualityRubricJudge,
): Promise<QualityRubricReport> {
  try {
    const run = judge ?? createRubricQualityJudge();
    return await run(input);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Rubric judge 调用失败";
    return emptyRubricSkipped(message);
  }
}

// ── 成对盲评 Pairwise A/B ─────────────────────────────────────

export interface QualityPairwiseInput {
  title: string;
  sectionLabel: string;
  constraintsNote?: string;
  baselineDraft: string;
  candidateDraft: string;
  /** true 时把 candidate 放前面（A）、baseline 放后面（B），用于消除位置偏置 */
  swapOrder?: boolean;
}

const PAIRWISE_SYSTEM = [
  "你是严格的农业科研期刊审稿专家。下面给出同一写作任务的两份匿名稿件（稿件 A 与 稿件 B），请逐维盲评谁更优。",
  "只输出一个 JSON 对象，不要 markdown 围栏，不要解释。",
  "winner 只能是 \"A\"、\"B\" 或 \"tie\"。判断依据必须指向具体缺陷（如参数脑补、引用跑题、体例违规、脏标记、论述深度、克制语气），禁止仅因字数更长判胜。",
  '格式：{"overall":"A|B|tie","summary":"一句总评","dimensions":{"grounding_fidelity":{"winner":"A|B|tie","reason":"..."},"citation_relevance":{"winner":"A|B|tie","reason":"..."},"section_convention":{"winner":"A|B|tie","reason":"..."},"argument_depth":{"winner":"A|B|tie","reason":"..."},"tone_restraint":{"winner":"A|B|tie","reason":"..."},"coherence_polish":{"winner":"A|B|tie","reason":"..."}}}',
].join("\n");

function emptyPairwiseSkipped(reason: string): QualityPairwiseReport {
  return {
    overallWinner: "tie",
    dimensions: [],
    summary: "",
    skipped: true,
    skipReason: reason,
  };
}

function mapAbToWinner(raw: unknown, swapOrder: boolean): QualityPairwiseWinner {
  const s = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (s === "A") return swapOrder ? "candidate" : "baseline";
  if (s === "B") return swapOrder ? "baseline" : "candidate";
  return "tie";
}

export function parseQualityPairwiseJson(
  text: string,
  swapOrder = false,
): QualityPairwiseReport {
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first < 0 || last <= first) {
    return emptyPairwiseSkipped("Pairwise LLM 输出无法解析为 JSON 对象");
  }
  const slice = text.slice(first, last + 1);
  let raw: Record<string, unknown> | null = null;
  try {
    raw = JSON.parse(slice) as Record<string, unknown>;
  } catch {
    try {
      raw = JSON.parse(sanitizeJsonSlice(slice)) as Record<string, unknown>;
    } catch {
      raw = null;
    }
  }
  if (raw) {
    const dimMap =
      raw.dimensions && typeof raw.dimensions === "object"
        ? (raw.dimensions as Record<string, unknown>)
        : {};
    const dimensions: QualityPairwiseDimResult[] = [];
    for (const key of RUBRIC_KEYS) {
      const entry = dimMap[key];
      const rec =
        entry && typeof entry === "object"
          ? (entry as Record<string, unknown>)
          : {};
      dimensions.push({
        key,
        label: QUALITY_RUBRIC_LABELS[key],
        winner: mapAbToWinner(rec.winner, swapOrder),
        reason: typeof rec.reason === "string" ? rec.reason.trim() : "",
      });
    }
    return {
      overallWinner: mapAbToWinner(raw.overall, swapOrder),
      dimensions,
      summary: typeof raw.summary === "string" ? raw.summary.trim() : "",
      skipped: false,
    };
  }
  // 容错回退：comment/reason 含未转义引号时逐维正则提取
  const overallMatch = slice.match(/"overall"\s*:\s*"(A|B|tie)"/i);
  if (!overallMatch) return emptyPairwiseSkipped("Pairwise LLM 输出 JSON 非法");
  const summaryMatch = slice.match(/"summary"\s*:\s*"([^"\n]{1,160})/);
  const dimensions: QualityPairwiseDimResult[] = [];
  for (const key of RUBRIC_KEYS) {
    const wm = slice.match(new RegExp(`"${key}"\\s*:\\s*\\{[^}]*?"winner"\\s*:\\s*"(A|B|tie)"`, "i"));
    const rm = slice.match(new RegExp(`"${key}"\\s*:\\s*\\{[^}]*?"reason"\\s*:\\s*"([^"\\n]{1,120})`));
    dimensions.push({
      key,
      label: QUALITY_RUBRIC_LABELS[key],
      winner: mapAbToWinner(wm ? wm[1] : "tie", swapOrder),
      reason: rm ? rm[1].trim() : "",
    });
  }
  return {
    overallWinner: mapAbToWinner(overallMatch[1], swapOrder),
    dimensions,
    summary: summaryMatch ? summaryMatch[1].trim() : "",
    skipped: false,
  };
}

export type QualityPairwiseJudge = (
  input: QualityPairwiseInput,
) => Promise<QualityPairwiseReport>;

export function createPairwiseQualityJudge(): QualityPairwiseJudge {
  return async (input: QualityPairwiseInput): Promise<QualityPairwiseReport> => {
    const { provider, keyError } = getAgentModelConfig("verifier");
    if (keyError) return emptyPairwiseSkipped(keyError);
    const swap = input.swapOrder === true;
    const draftA = swap ? input.candidateDraft : input.baselineDraft;
    const draftB = swap ? input.baselineDraft : input.candidateDraft;
    const userPrompt = [
      `题目：${input.title}`,
      `章节：${input.sectionLabel}`,
      input.constraintsNote ? `【给定约束】\n${input.constraintsNote}` : "",
      `【稿件 A】\n${clip(draftA, RUBRIC_MAX_SECTION_CHARS)}`,
      `【稿件 B】\n${clip(draftB, RUBRIC_MAX_SECTION_CHARS)}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const text = await callAINonStreaming({
      provider,
      messages: [
        { role: "system", content: PAIRWISE_SYSTEM },
        { role: "user", content: userPrompt },
      ],
      temperature: 0,
    });
    return parseQualityPairwiseJson(text, swap);
  };
}

export async function evaluateQualityPairwise(
  input: QualityPairwiseInput,
  judge?: QualityPairwiseJudge,
): Promise<QualityPairwiseReport> {
  try {
    const run = judge ?? createPairwiseQualityJudge();
    return await run(input);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Pairwise judge 调用失败";
    return emptyPairwiseSkipped(message);
  }
}
