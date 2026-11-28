import { z } from "zod";
import type { AgentContext } from "@/lib/agent/types";
import { isSoftGroundable } from "@/lib/reference-evidence";
import { findReferenceRowsLite } from "@/lib/reference-rows";
import {
  fullReadBudgetError,
  recordReferenceRead,
} from "@/lib/agent/reading-pack";
import {
  coerceOptionalBoolean,
  coerceOptionalNumber,
  defineTool,
} from "@/lib/agent/core/define-tool";
import { localRAG } from "@/lib/rag";

const MAX_ABSTRACT_RETURN = 6000;
const MAX_BATCH_ABSTRACT_RETURN = 800;
const MAX_BATCH_INDICES = 30;
const MAX_FULLTEXT_RETURN = 12_000;

/** 解析单个数字或区间片段（如 "3"、"19-37"、"19–37"、"[19]–[37]"） */
function expandIndexToken(token: string, out: number[]): void {
  const cleaned = token.replace(/[\[\]【】()（）]/g, "").trim();
  if (!cleaned) return;
  const rangeMatch = cleaned.match(/^(\d+)\s*[-–—－~～至到]\s*(\d+)$/);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if (Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= 1) {
      const start = Math.min(a, b);
      const end = Math.min(Math.max(a, b), start + MAX_BATCH_INDICES);
      for (let i = start; i <= end; i += 1) out.push(i);
    }
    return;
  }
  const n = Number(cleaned);
  if (Number.isFinite(n) && n >= 1) {
    out.push(Math.floor(n));
  }
}

/** 宽容解析编号数组：兼容 number[]、JSON 数组字符串、逗号/区间字符串（如 "3,6,19-25"） */
const coerceOptionalIndexArray = z.preprocess((val) => {
  if (val === undefined || val === null || val === "") return undefined;
  const raw: number[] = [];
  if (Array.isArray(val)) {
    for (const item of val) {
      if (typeof item === "number" && Number.isFinite(item) && item >= 1) {
        raw.push(Math.floor(item));
      } else if (typeof item === "string") {
        expandIndexToken(item, raw);
      }
    }
  } else if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === "number" && Number.isFinite(item) && item >= 1) {
              raw.push(Math.floor(item));
            } else if (typeof item === "string") {
              expandIndexToken(item, raw);
            }
          }
        }
      } catch {
        /* 退回按分隔符拆分，如 "[3][6][19]–[25]" */
      }
    }
    if (raw.length === 0) {
      const normalized = trimmed.replace(/\]\s*\[/g, ",");
      for (const part of normalized.split(/[,，、;；\s]+/)) {
        expandIndexToken(part, raw);
      }
    }
  } else {
    return val;
  }
  const unique: number[] = [];
  const seen = new Set<number>();
  for (const n of raw) {
    if (n >= 1 && !seen.has(n)) {
      seen.add(n);
      unique.push(n);
    }
  }
  return unique;
}, z.array(z.number().int().positive()).optional()).optional();

const readReferenceSchema = z.object({
  index: coerceOptionalNumber,
  indices: coerceOptionalIndexArray,
  doi: z.string().trim().optional().default(""),
  includeFullText: coerceOptionalBoolean,
});

/**
 * 读取项目参考文献的题录 + 摘要（支持单篇或批量 indices，单篇可选顺带读取本地知识库全文）。
 */
export const readReferenceTool = defineTool({
  name: "read_reference",
  description:
    "按编号或 DOI 读取项目参考文献的题录与摘要。需核对多篇文献（如补引、配引用）时请直接传 indices 数组（单次最多 30 篇），禁止逐条循环调用。需核查单篇本地 PDF 原文细节时可设 includeFullText=true（受本会话 4 篇全文配额限制）。",
  parameters: {
    type: "object",
    properties: {
      index: {
        type: "number",
        description: "单篇参考文献编号（1-based，与正文 [n] 一致）",
      },
      indices: {
        type: "array",
        items: { type: "number" },
        description:
          "批量读取多个编号（1-based，单次最多 30 篇，如 [3, 6, 13, 14]；补引/配引用时优先用此参数一次读完）",
      },
      doi: {
        type: "string",
        description: "可选：按 DOI 查找（与 index 二选一或同时作校验）",
      },
      includeFullText: {
        type: "boolean",
        description: "可选：仅单篇有效；为 true 且该文献已关联知识库 PDF 时，同时返回清洗后的原文全文片段",
      },
    },
    required: [],
  },
  schema: readReferenceSchema,
  safety: "read",
  async execute(params, ctx: AgentContext) {
    if (!ctx.projectId) {
      return { success: false, error: "read_reference 需要绑定 projectId" };
    }

    const batchIndices = params.indices && params.indices.length > 0 ? params.indices : undefined;
    const indexRaw =
      params.index !== undefined
        ? params.index
        : batchIndices && batchIndices.length === 1 && params.includeFullText
          ? batchIndices[0]
          : undefined;
    const doi = params.doi.toLowerCase();

    if (batchIndices && !(batchIndices.length === 1 && params.includeFullText)) {
      const refs = await findReferenceRowsLite(ctx.projectId, ctx.userId);
      const sliced = batchIndices.slice(0, MAX_BATCH_INDICES);
      const overflow = Math.max(0, batchIndices.length - sliced.length);
      const missing: number[] = [];
      const items: Array<{
        index: number;
        content: string;
        title: string | null;
        doi: string | null;
        abstract: string | null;
        abstractChars: number;
        truncated: boolean;
        softGroundable: boolean;
      }> = [];

      let withAbstractCount = 0;
      for (const reqIdx of sliced) {
        const ref = refs[reqIdx - 1];
        if (!ref) {
          missing.push(reqIdx);
          continue;
        }
        const idx = ref.order + 1;
        const abstract = ref.abstract?.trim() || "";
        const truncated = abstract.length > MAX_BATCH_ABSTRACT_RETURN;
        const abstractOut = truncated
          ? `${abstract.slice(0, MAX_BATCH_ABSTRACT_RETURN)}…`
          : abstract;
        const softGroundable = isSoftGroundable(abstract);
        if (softGroundable) {
          withAbstractCount += 1;
          recordReferenceRead(ctx, idx, "abstract");
        }
        items.push({
          index: idx,
          content: ref.content,
          title: ref.title,
          doi: ref.doi,
          abstract: abstractOut || null,
          abstractChars: abstract.length,
          truncated,
          softGroundable,
        });
      }

      if (items.length === 0) {
        return {
          success: false,
          error: `未找到指定参考文献 [${missing.join(", ")}]（项目共 ${refs.length} 篇）`,
        };
      }

      const notes: string[] = [
        "批量模式返回各篇题录与摘要，可直接按摘要把相关 [n] 挂到对应正文主张，勿编造摘要未出现的精确数值。",
      ];
      if (params.includeFullText) {
        notes.push("批量读取不含全文，如需某篇 PDF 原文请单独传 index + includeFullText=true。");
      }
      if (overflow > 0) {
        notes.push(`单次最多 30 篇，其余 ${overflow} 篇未包含，可分批传入 indices。`);
      }
      if (missing.length > 0) {
        notes.push(`越界未找到编号：[${missing.join(", ")}]（项目共 ${refs.length} 篇）。`);
      }

      return {
        success: true,
        data: {
          batch: true,
          count: items.length,
          withAbstractCount,
          missing,
          ...(overflow > 0 ? { truncatedCount: overflow } : {}),
          references: items,
          hint: notes.join(" "),
        },
        summary: `批量读取 ${items.length} 篇参考文献（${withAbstractCount} 篇有摘要${items.length - withAbstractCount > 0 ? `，${items.length - withAbstractCount} 篇仅题录` : ""}${missing.length > 0 ? `，${missing.length} 篇越界` : ""}）`,
      };
    }

    if (indexRaw === undefined && !doi) {
      return { success: false, error: "请提供 index（编号）、indices（批量编号）或 doi" };
    }

    const refs = await findReferenceRowsLite(ctx.projectId, ctx.userId);

    let ref =
      indexRaw !== undefined && indexRaw >= 1
        ? refs[Math.floor(indexRaw) - 1]
        : undefined;

    if (!ref && doi) {
      ref = refs.find((r) => r.doi?.trim().toLowerCase() === doi);
    }

    if (!ref) {
      return {
        success: false,
        error:
          indexRaw !== undefined
            ? `未找到参考文献 [${Math.floor(indexRaw)}]（项目共 ${refs.length} 篇）`
            : `未找到 DOI=${doi} 的参考文献`,
      };
    }

    const index = ref.order + 1;
    const abstract = ref.abstract?.trim() || "";
    const truncated = abstract.length > MAX_ABSTRACT_RETURN;
    const abstractOut = truncated
      ? `${abstract.slice(0, MAX_ABSTRACT_RETURN)}…`
      : abstract;

    const softGroundable = isSoftGroundable(abstract);
    if (softGroundable) {
      recordReferenceRead(ctx, index, "abstract");
    }

    // 可选一站式读取知识库全文（受 4 篇全文配额约束）
    let fullTextOut: string | null = null;
    let fullTextChars = 0;
    let fullTextNote: string | undefined;
    if (params.includeFullText) {
      const budget = fullReadBudgetError(ctx, index);
      if (budget) {
        fullTextNote = budget;
      } else {
        const mappedSource = ctx.projectSnapshot?.referenceSourceNames?.find(
          (item) => item.refIndex === index,
        )?.sourceName;
        const candidate =
          mappedSource
          || (ref.content.trim().toLowerCase().endsWith(".pdf") ? ref.content.trim() : undefined);
        if (candidate) {
          const ft = await localRAG.getFullText(candidate).catch(() => "");
          if (ft) {
            fullTextChars = ft.length;
            fullTextOut =
              ft.length > MAX_FULLTEXT_RETURN
                ? ft.slice(0, MAX_FULLTEXT_RETURN / 2) + "\n…[省略]…\n" + ft.slice(-MAX_FULLTEXT_RETURN / 2)
                : ft;
            recordReferenceRead(ctx, index, "full");
          } else {
            fullTextNote = "知识库未命中该篇全文索引，已返回题录/摘要";
          }
        } else {
          fullTextNote = "该篇未关联本地知识库 PDF，仅提供题录/摘要";
        }
      }
    }

    return {
      success: true,
      data: {
        index,
        content: ref.content,
        title: ref.title,
        doi: ref.doi,
        abstract: abstractOut || null,
        abstractChars: abstract.length,
        truncated,
        softGroundable,
        openAccessUrl: ref.openAccessUrl,
        externalSource: ref.externalSource,
        ...(params.includeFullText
          ? {
              fullText: fullTextOut,
              fullTextChars,
              fullTextNote,
            }
          : {}),
        hint: fullTextOut
          ? "已获取知识库全文与题录：写作/核引请严格以原文事实为准。"
          : softGroundable
            ? "有摘要：写作时可概括引用并标 [n]；勿编造摘要未出现的精确数据。"
            : "无摘要：仅书目。请优先 search_knowledge / 知识库全文，或换有摘要的外部文献。",
      },
      summary: fullTextOut
        ? `已读 [${index}] 全文（${fullTextChars} 字）`
        : softGroundable
          ? `已读 [${index}] 摘要（${abstract.length} 字）`
          : `已读 [${index}] 题录（无摘要）`,
    };
  },
});
