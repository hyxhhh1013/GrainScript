/**
 * 论文质量评测（W3-AP-QUALITY-EVAL / QUALITY-JUDGE）— 两把尺。
 *
 * 规则尺（checks/score，确定性）：CI 地板。prompt/门禁改完跑一次，判断方向对不对。
 * 模型尺（llm-judge.ts）：仅 `eval:quality` 回归对照；禁止进 write_section / toolsNode。
 *
 * 规则四维：
 * - structure   结构完整性（必选节 + 主体节篇幅）
 * - citation    引用支撑（越界硬检 + 词重叠可疑占比；claim 级判定见 validate_citations）
 * - consistency 跨节一致性（数据-结论回扣 + 方法-结果术语连续性）
 * - overclaim   结论语气克制（overclaim 措辞 vs hedge）
 */

import type { EvidenceClaim } from "@/contracts/data-source";

export interface QualitySection {
  key: string;
  title: string;
  content: string;
}

export interface QualityReference {
  index: number;
  title?: string | null;
  abstract?: string | null;
  content?: string | null;
}

export type QualityDimensionKey =
  | "structure"
  | "citation"
  | "consistency"
  | "overclaim";

export interface QualityDimensionResult {
  key: QualityDimensionKey;
  label: string;
  /** 0-100 */
  score: number;
  issues: string[];
  strengths: string[];
}

export type QualityHardGateCode =
  | "internal_tag_leak"
  | "cite_format_dirty"
  | "abstract_has_cite"
  | "embedded_bib"
  | "conclusion_has_table"
  | "conclusion_too_long"
  | "results_number_ungrounded"
  | "cite_oob";

export interface QualityHardGateFinding {
  code: QualityHardGateCode;
  sectionKey: string;
  message: string;
  excerpt?: string;
}

export interface QualityEvalInput {
  title?: string;
  sections: QualitySection[];
  references: QualityReference[];
  /** 可选：试验数据声明，供结果章硬红线对账与 LLM-judge 事实保真评审 */
  dataClaims?: EvidenceClaim[];
  /** 可选：用户输入约束/试验条件摘要，供 LLM-judge 检验是否脑补未提供参数 */
  constraintsNote?: string;
}

export interface QualityEvalReport {
  dimensions: QualityDimensionResult[];
  /** 0-100 加权总分（触发硬红线时会封顶并扣分） */
  overallScore: number;
  hardGatesPassed: boolean;
  hardGateFindings: QualityHardGateFinding[];
  issues: string[];
  strengths: string[];
  createdAt: string;
}

/** LLM-judge 四维（旧版兼容，保留不破坏现有单测） */
export type QualityLlmDimensionKey =
  | "citation_support"
  | "data_conclusion"
  | "overclaim"
  | "coherence";

export interface QualityLlmDimensionScore {
  key: QualityLlmDimensionKey;
  label: string;
  /** 0-100 */
  score: number;
  comment: string;
}

export interface QualityLlmReport {
  dimensions: QualityLlmDimensionScore[];
  /** 四维算术平均，0-100 */
  overallScore: number;
  skipped: boolean;
  skipReason?: string;
}

export type QualityPaperJudge = (input: QualityEvalInput) => Promise<QualityLlmReport>;

/** 6 维锚定 Rubric（1-5 分，解决 0-100 礼貌分无区分度问题） */
export type QualityRubricDimensionKey =
  | "grounding_fidelity"
  | "citation_relevance"
  | "section_convention"
  | "argument_depth"
  | "tone_restraint"
  | "coherence_polish";

export interface QualityRubricDimensionScore {
  key: QualityRubricDimensionKey;
  label: string;
  /** 1-5 整数分 */
  score: number;
  comment: string;
}

export interface QualityRubricReport {
  dimensions: QualityRubricDimensionScore[];
  /** 6 维均值，1.0-5.0 */
  meanScore: number;
  skipped: boolean;
  skipReason?: string;
}

export type QualityPairwiseWinner = "candidate" | "baseline" | "tie";

export interface QualityPairwiseDimResult {
  key: QualityRubricDimensionKey;
  label: string;
  winner: QualityPairwiseWinner;
  reason: string;
}

export interface QualityPairwiseReport {
  overallWinner: QualityPairwiseWinner;
  dimensions: QualityPairwiseDimResult[];
  summary: string;
  skipped: boolean;
  skipReason?: string;
}
