import type { AgentContext, ToolDefinition } from "@/lib/agent/types";
import { isSoftGroundable } from "@/lib/reference-evidence";
import { findReferenceRowsLite } from "@/lib/reference-rows";
import prisma from "@/lib/prisma";

/**
 * 列出当前项目参考文献（Phase 1 文献策略 / 引用检查前自取上下文）。
 */
export const listReferencesTool: ToolDefinition = {
  name: "list_references",
  description:
    "列出项目已收录的参考文献目录卡（编号、短题录、是否有摘要/PDF）。写引用前先全量浏览再选题精读；"
    + "有摘要用 read_reference，有 sourceName 可用 read_full_text / search_knowledge(sourceKey)",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "可选：在文献文本中过滤（不区分大小写）",
      },
      limit: {
        type: "number",
        description: "最多返回条数，默认 120，上限 200",
      },
      onlyWithAbstract: {
        type: "boolean",
        description: "若 true，只返回有摘要、可 soft-grounded 的条目",
      },
    },
    required: [],
  },
  safety: "read",
  async execute(params, ctx: AgentContext) {
    if (!ctx.projectId) {
      return { success: false, error: "list_references 需要绑定 projectId" };
    }

    const refs = await findReferenceRowsLite(ctx.projectId, ctx.userId);

    // 引用-分类映射（ReferenceSource：refIndex(1基) → sourceName/category），
    // 让 Agent 在写作时能看到「分类编码」结果并据此引用/组织
    const sourceMap = new Map<
      number,
      { sourceName: string; category: string }
    >();
    try {
      const sources = await prisma.referenceSource.findMany({
        where: { projectId: ctx.projectId },
        select: { refIndex: true, sourceName: true, category: true },
      });
      for (const s of sources) {
        sourceMap.set(s.refIndex, {
          sourceName: s.sourceName || "",
          category: s.category || "",
        });
      }
    } catch {
      /* 映射读取失败不阻断列表 */
    }

    const query = String(params.query ?? "").trim().toLowerCase();
    const limit = Math.min(Math.max(Number(params.limit) || 120, 1), 200);
    const onlyWithAbstract =
      params.onlyWithAbstract === true
      || params.onlyWithAbstract === "true"
      || params.onlyWithAbstract === 1
      || params.onlyWithAbstract === "1";

    let rows = refs.map((r) => {
      const text = (r.content ?? "").replace(/\s+/g, " ").trim();
      const hasAbstract = isSoftGroundable(r.abstract);
      const src = sourceMap.get(r.order + 1);
      return {
        index: r.order + 1,
        text,
        title: r.title,
        doi: r.doi,
        hasAbstract,
        category: src?.category || undefined,
        sourceName: src?.sourceName || undefined,
      };
    });

    if (onlyWithAbstract) {
      rows = rows.filter((r) => r.hasAbstract);
    }

    if (query) {
      rows = rows.filter(
        (r) =>
          r.text.toLowerCase().includes(query)
          || (r.title ?? "").toLowerCase().includes(query)
          || (r.doi ?? "").toLowerCase().includes(query),
      );
    }

    const withAbstractCount = refs.filter((r) => isSoftGroundable(r.abstract)).length;
    const total = rows.length;
    const sliced = rows.slice(0, limit).map((r) => ({
      index: r.index,
      text: r.text.length > 140 ? `${r.text.slice(0, 140)}…` : r.text,
      title: r.title
        ? (r.title.length > 80 ? `${r.title.slice(0, 80)}…` : r.title)
        : r.title,
      doi: r.doi,
      hasAbstract: r.hasAbstract,
      hasPdf: Boolean(r.sourceName),
      category: r.category,
      sourceName: r.sourceName,
    }));

    const dupBuckets = new Map<string, number[]>();
    if (!query) {
      for (const r of rows) {
        const doiKey = r.doi ? `doi:${r.doi.trim().toLowerCase()}` : "";
        const srcKey = r.sourceName
          ? `src:${r.sourceName.replace(/\.pdf$/i, "").trim().toLowerCase()}`
          : "";
        const titleNorm = (r.title || r.text)
          .toLowerCase()
          .replace(/[\s\p{P}\p{S}]+/gu, "")
          .slice(0, 60);
        const key = doiKey || srcKey || (titleNorm.length >= 12 ? `title:${titleNorm}` : "");
        if (!key) continue;
        const list = dupBuckets.get(key) ?? [];
        list.push(r.index);
        dupBuckets.set(key, list);
      }
    }
    const duplicateGroups = [...dupBuckets.values()].filter((g) => g.length > 1);
    const dupHint =
      duplicateGroups.length > 0
        ? `；检测到 ${duplicateGroups.length} 组疑似重复编号（${duplicateGroups.map((g) => `[${g.join(",")}]`).slice(0, 8).join("、")}），可直接 remove_references 清理，勿重复调用 list_references`
        : "";

    return {
      success: true,
      data: {
        totalInProject: refs.length,
        withAbstract: withAbstractCount,
        matched: total,
        returned: sliced.length,
        query: query || null,
        references: sliced,
        ...(duplicateGroups.length > 0 ? { duplicateGroups } : {}),
      },
      summary: query
        ? `项目文献 ${refs.length} 条（有摘要 ${withAbstractCount}），匹配「${query}」${total} 条，返回 ${sliced.length} 条目录卡`
        : `项目文献共 ${refs.length} 条（有摘要 ${withAbstractCount}），返回 ${sliced.length} 条目录卡${dupHint}；请选题后 read_reference，不要直接 write_section`,
    };
  },
};
