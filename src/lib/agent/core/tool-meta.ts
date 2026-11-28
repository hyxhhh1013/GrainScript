/**
 * Agent 工具元数据单一事实源（SSOT）。
 *
 * 所有运行时白名单（并行只读、只读交付判定、antispam 进展/空转、领域分组裁剪）
 * 统一从此表派生，避免 10+ 处手写 `new Set([...])` 各自漂移。
 *
 * 新增工具时：在 registry.ts 挂表 + 在此表补一行元数据（单测强制 100% 对齐）。
 */

import type { ToolDomain, ToolMeta } from "@/lib/agent/types";

export const TOOL_DOMAIN_LABELS: Record<ToolDomain, string> = {
  project: "项目与上下文",
  literature: "文献检索与阅读",
  writing: "大纲蓝图与撰写",
  figure: "数据与科研作图",
  review: "核查审查与润色",
  memory: "对话与记忆",
};

export const TOOL_META: Readonly<Record<string, ToolMeta>> = {
  // === 对话与记忆 ===
  ask_user: {
    domain: "memory",
    countsAsReadOnly: true,
    contextRead: true,
  },
  recall_recent_work: {
    domain: "memory",
    countsAsReadOnly: true,
    contextRead: true,
  },
  update_work_memory: {
    domain: "memory",
    countsAsReadOnly: true,
    contextRead: true,
  },

  // === 项目与上下文 ===
  inspect_project: {
    domain: "project",
    parallelSafe: true,
    countsAsReadOnly: true,
    contextRead: true,
  },
  read_section: {
    domain: "project",
    parallelSafe: true,
    countsAsReadOnly: true,
    contextRead: true,
  },
  read_project_asset: {
    domain: "project",
    parallelSafe: true,
    countsAsReadOnly: true,
    contextRead: true,
  },
  list_attachments: {
    domain: "project",
    parallelSafe: true,
    countsAsReadOnly: true,
    contextRead: true,
  },
  read_attachment: {
    domain: "project",
    parallelSafe: true,
    countsAsReadOnly: true,
    contextRead: true,
  },
  open_blueprint_workspace: {
    domain: "project",
  },
  analyze_direction: {
    domain: "project",
    countsAsReadOnly: true,
  },
  export_manuscript_markdown: {
    domain: "project",
  },
  update_paper_config: {
    domain: "project",
    countsAsProgress: true,
  },
  ingest_project_data: {
    domain: "project",
    countsAsProgress: true,
    fingerprintBlind: true,
  },

  // === 文献检索与阅读 ===
  list_references: {
    domain: "literature",
    parallelSafe: true,
    countsAsReadOnly: true,
    contextRead: true,
  },
  read_reference: {
    domain: "literature",
    parallelSafe: true,
    countsAsReadOnly: true,
    contextRead: true,
  },
  read_full_text: {
    domain: "literature",
    parallelSafe: true,
    countsAsReadOnly: true,
    contextRead: true,
  },
  search_knowledge: {
    domain: "literature",
    parallelSafe: true,
    countsAsReadOnly: true,
  },
  search_external: {
    domain: "literature",
    parallelSafe: true,
    countsAsReadOnly: true,
  },
  import_reference: {
    domain: "literature",
    countsAsProgress: true,
  },
  save_reference_classification: {
    domain: "literature",
    countsAsProgress: true,
    fingerprintBlind: true,
  },
  remove_references: {
    domain: "literature",
    countsAsProgress: true,
  },

  // === 大纲蓝图与撰写 ===
  generate_outline: {
    domain: "writing",
    countsAsProgress: true,
  },
  generate_writing_blueprint: {
    domain: "writing",
    countsAsProgress: true,
  },
  write_section: {
    domain: "writing",
    countsAsProgress: true,
  },
  refine_content: {
    domain: "writing",
    countsAsProgress: true,
  },
  apply_revision_item: {
    domain: "writing",
    countsAsProgress: true,
  },
  write_bilingual_abstract: {
    domain: "writing",
    countsAsProgress: true,
  },

  // === 数据与科研作图 ===
  list_plot_sources: {
    domain: "figure",
    parallelSafe: true,
    countsAsReadOnly: true,
    contextRead: true,
  },
  read_figure: {
    domain: "figure",
    parallelSafe: true,
    countsAsReadOnly: true,
  },
  generate_chart: {
    domain: "figure",
    countsAsProgress: true,
    fingerprintBlind: true,
    heavyFigureSchema: true,
  },
  plot_peak_stack: {
    domain: "figure",
    countsAsProgress: true,
    fingerprintBlind: true,
    heavyFigureSchema: true,
  },
  plot_panel_grid: {
    domain: "figure",
    countsAsProgress: true,
    fingerprintBlind: true,
    heavyFigureSchema: true,
  },
  plot_curve_overlay: {
    domain: "figure",
    countsAsProgress: true,
    fingerprintBlind: true,
    heavyFigureSchema: true,
  },
  generate_xrd_analysis: {
    domain: "figure",
    countsAsProgress: true,
    fingerprintBlind: true,
    heavyFigureSchema: true,
  },
  generate_table: {
    domain: "figure",
    countsAsProgress: true,
    fingerprintBlind: true,
    heavyFigureSchema: true,
  },
  draft_mechanism_figure: {
    domain: "figure",
    countsAsProgress: true,
    fingerprintBlind: true,
    heavyFigureSchema: true,
  },
  illustrate_mechanism_figure: {
    domain: "figure",
    countsAsProgress: true,
    fingerprintBlind: true,
    heavyFigureSchema: true,
  },
  remove_figure: {
    domain: "figure",
    countsAsProgress: true,
    fingerprintBlind: true,
  },

  // === 核查审查与润色 ===
  validate_citations: {
    domain: "review",
    countsAsReadOnly: true,
    countsAsProgress: true,
  },
  verify_content: {
    domain: "review",
    countsAsReadOnly: true,
  },
  review_content: {
    domain: "review",
    countsAsReadOnly: true,
  },
  check_consistency: {
    domain: "review",
    countsAsReadOnly: true,
  },
  check_plagiarism: {
    domain: "review",
    countsAsReadOnly: true,
  },
  rewrite_plagiarism: {
    domain: "review",
  },
  run_review_rounds: {
    domain: "review",
    countsAsProgress: true,
  },
  parse_revision_comments: {
    domain: "review",
  },
};

function deriveSet(pred: (meta: ToolMeta) => boolean): Set<string> {
  const out = new Set<string>();
  for (const [name, meta] of Object.entries(TOOL_META)) {
    if (pred(meta)) out.add(name);
  }
  return out;
}

/** 纯读、无确认、无 checkpoint/记忆副作用、可乱序并行的工具 */
export const DERIVED_PARALLEL_READ_TOOLS: ReadonlySet<string> = deriveSet((m) =>
  Boolean(m.parallelSafe),
);

/** 只读 / 不改项目的工具：成功调用不算「这一轮做出了东西」 */
export const DERIVED_READ_ONLY_TOOLS: ReadonlySet<string> = deriveSet((m) =>
  Boolean(m.countsAsReadOnly),
);

/** 取上下文只读工具：连续调用不计入 antispam 空转 */
export const DERIVED_CONTEXT_READ_TOOLS: ReadonlySet<string> = deriveSet((m) =>
  Boolean(m.contextRead),
);

/** 可能推进项目的工具（成功后应刷新 fingerprint） */
export const DERIVED_PROGRESS_TOOLS: ReadonlySet<string> = deriveSet((m) =>
  Boolean(m.countsAsProgress),
);

/** 成功即算进展、但 fingerprint 可能捕不到的工具 */
export const DERIVED_FINGERPRINT_BLIND_PROGRESS_TOOLS: ReadonlySet<string> = deriveSet((m) =>
  Boolean(m.fingerprintBlind),
);

/** 重型科研作图工具（8 个，占全量 schema ~36%，非图表轮次可按需裁剪） */
export const DERIVED_HEAVY_FIGURE_TOOLS: ReadonlySet<string> = deriveSet((m) =>
  Boolean(m.heavyFigureSchema),
);

export function getToolDomain(name: string): ToolDomain {
  return TOOL_META[name]?.domain ?? "project";
}
