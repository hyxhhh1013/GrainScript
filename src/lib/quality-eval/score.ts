/**
 * 质量评测聚合：四个维度加权得到 overallScore（0-100）。
 * 权重向「引用支撑」倾斜——它是论文「可不可信」的最强信号。
 *
 * 保持同步纯函数。LLM-judge 在 llm-judge.ts，由 eval:quality 单独调用，勿从此文件 import。
 */

import {
  checkCitation,
  checkConsistency,
  checkHardGates,
  checkOverclaim,
  checkStructure,
} from "./checks";
import type {
  QualityDimensionKey,
  QualityEvalInput,
  QualityEvalReport,
} from "./types";

const WEIGHTS: Record<QualityDimensionKey, number> = {
  structure: 0.25,
  citation: 0.35,
  consistency: 0.25,
  overclaim: 0.15,
};

const HARD_GATE_SCORE_CAP = 75;
const HARD_GATE_PENALTY_PER_FINDING = 8;

export function evaluateQuality(input: QualityEvalInput): QualityEvalReport {
  const dimensions = [
    checkStructure(input.sections),
    checkCitation(input.sections, input.references),
    checkConsistency(input.sections),
    checkOverclaim(input.sections),
  ];

  const hardGateFindings = checkHardGates(input);
  const hardGatesPassed = hardGateFindings.length === 0;

  const rawScore = Math.round(
    dimensions.reduce((sum, d) => sum + d.score * WEIGHTS[d.key], 0),
  );
  const overallScore = hardGatesPassed
    ? rawScore
    : Math.max(
        0,
        Math.min(rawScore, HARD_GATE_SCORE_CAP)
          - (hardGateFindings.length - 1) * HARD_GATE_PENALTY_PER_FINDING,
      );

  const hardGateIssues = hardGateFindings.map((f) => `[硬红线:${f.code}] ${f.message}`);

  return {
    dimensions,
    overallScore,
    hardGatesPassed,
    hardGateFindings,
    issues: [
      ...hardGateIssues,
      ...dimensions.flatMap((d) => d.issues.map((i) => `[${d.label}] ${i}`)),
    ],
    strengths: dimensions.flatMap((d) =>
      d.strengths.map((s) => `[${d.label}] ${s}`),
    ),
    createdAt: new Date().toISOString(),
  };
}

export { WEIGHTS };
