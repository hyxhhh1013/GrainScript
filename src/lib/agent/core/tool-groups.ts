/**
 * 按轮次意图动态裁剪重型工具 Schema（降低每轮 Prompt Token 消耗与模型选错率）。
 *
 * 原则：保守裁剪、宁可多给绝不漏给。
 * - 8 个重型作图工具（generate_chart / plot_* / xrd / table / mechanism）占全量 schema ~36%。
 * - 仅当意图明确属于「纯文献 / 引用 / 分类 / 摘要 / 查重 / 审查 / 改配置」且用户原话未提及
 *   图表/表格/XRD/曲线/机理/数据文件时，本轮省略这 8 个重型作图 schema。
 * - `draft` / `ap_full` / `outline` / `open` / `data` / `figure` 等均全量保留。
 */

import type { IntentKind } from "@/contracts/agent-intent";
import { DERIVED_HEAVY_FIGURE_TOOLS } from "@/lib/agent/core/tool-meta";

/** 明确不涉及科研作图/制表的窄意图集合 */
const NON_FIGURE_INTENTS: ReadonlySet<IntentKind> = new Set([
  "literature",
  "citation",
  "citation_apply",
  "classify",
  "abstract_finish",
  "review_request",
  "pipeline_abstract",
  "pipeline_review",
  "pipeline_check",
]);

/** 用户原话中一旦出现这些词，即使意图偏窄也完整保留作图工具 */
const FIGURE_HINT_RE =
  /图|表|三线表|配图|机理|流程|曲线|堆叠|热图|柱状|折线|散点|xrd|ftir|raman|sem|tem|bet|xps|dft|tga|dsc|csv|xlsx|plot|chart|figure|table|diagram|spectrum|spectra|peak/i;

export function selectToolsForTurn<T extends { name: string }>(
  tools: readonly T[],
  opts: {
    intentKind?: IntentKind | null;
    goal?: string | null;
  },
): T[] {
  const { intentKind, goal } = opts;
  if (!intentKind || !NON_FIGURE_INTENTS.has(intentKind)) {
    return [...tools];
  }
  if (goal && FIGURE_HINT_RE.test(goal)) {
    return [...tools];
  }
  return tools.filter((t) => !DERIVED_HEAVY_FIGURE_TOOLS.has(t.name));
}
