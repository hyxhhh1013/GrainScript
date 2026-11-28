/**
 * Agent 工具统一定义工厂（Zod 参数校验 + 模型宽容反序列化）。
 *
 * 痛点：LLM 经常把数组/对象/数字/布尔传成 JSON 字符串（如 `"[\"a\",\"b\"]"`、`"3"`、`"true"`）。
 * 统一通过 defineTool + coerce* 辅助器在入口完成宽容解析和结构化错误提示，
 * 让工具 execute 函数直接拿到强类型参数。
 */

import { z } from "zod";
import type {
  AgentContext,
  AgentToolResult,
  ToolDefinition,
  ToolMeta,
  ToolParameterSchema,
  ToolSafety,
} from "@/lib/agent/types";
import { TOOL_META } from "@/lib/agent/core/tool-meta";

/** 宽容解析字符串数组：兼容原生数组、JSON 数组字符串、按行/逗号分隔文本 */
export const coerceStringArray = z.preprocess((val) => {
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim()).filter(Boolean);
      } catch {
        /* 退回按行拆分 */
      }
    }
    return trimmed
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*•\d.)、\s]+/, "").trim())
      .filter(Boolean);
  }
  return val;
}, z.array(z.string()));

/** 宽容解析有限数字：兼容数字与数字字符串 */
export const coerceOptionalNumber = z
  .preprocess((val) => {
    if (val === undefined || val === null || val === "") return undefined;
    const n = typeof val === "number" ? val : Number(String(val).trim());
    return Number.isFinite(n) ? n : val;
  }, z.number().optional())
  .optional();

/** 宽容解析布尔值：兼容 true/false 与 "true"/"false"/"1"/"0" */
export const coerceOptionalBoolean = z
  .preprocess((val) => {
    if (val === undefined || val === null || val === "") return undefined;
    if (typeof val === "boolean") return val;
    if (typeof val === "string") {
      const low = val.trim().toLowerCase();
      if (low === "true" || low === "1") return true;
      if (low === "false" || low === "0") return false;
    }
    return val;
  }, z.boolean().optional())
  .optional();

/** 宽容解析 JSON 对象：兼容原生对象与 JSON 字符串 */
export const coerceJsonRecord = z.preprocess((val) => {
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}, z.record(z.string(), z.unknown()));

export function formatZodToolError(toolName: string, err: z.ZodError): string {
  const details = err.issues
    .slice(0, 4)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "params";
      return `${path}: ${issue.message}`;
    })
    .join("；");
  return `${toolName} 参数校验失败：${details}`;
}

export interface DefineToolOptions<TSchema extends z.ZodTypeAny> {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, ToolParameterSchema>;
    required: string[];
  };
  schema: TSchema;
  safety: ToolSafety;
  requiresConfirmation?: boolean;
  meta?: ToolMeta;
  execute: (params: z.infer<TSchema>, ctx: AgentContext) => Promise<AgentToolResult>;
}

/** 创建带 Zod 校验与元数据自动关联的 ToolDefinition */
export function defineTool<TSchema extends z.ZodTypeAny>(
  opts: DefineToolOptions<TSchema>,
): ToolDefinition {
  return {
    name: opts.name,
    description: opts.description,
    parameters: opts.parameters,
    safety: opts.safety,
    requiresConfirmation: opts.requiresConfirmation,
    meta: opts.meta ?? TOOL_META[opts.name],
    async execute(rawParams, ctx) {
      const parsed = opts.schema.safeParse(rawParams ?? {});
      if (!parsed.success) {
        return {
          success: false,
          error: formatZodToolError(opts.name, parsed.error),
        };
      }
      return opts.execute(parsed.data, ctx);
    },
  };
}
