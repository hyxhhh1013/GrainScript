import { Prisma } from "@prisma/client";

/** 递归剔除字符串中的 NUL 字符（PostgreSQL JSONB 禁止 \u0000） */
function stripNulChars(value: unknown): unknown {
  if (typeof value === "string") {
    return value.includes("\u0000") ? value.replace(/\u0000/g, "") : value;
  }
  if (Array.isArray(value)) {
    return value.map(stripNulChars);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripNulChars(v);
      }
    }
    return out;
  }
  return value;
}

/**
 * 将对象或 JSON 字符串转为 Prisma JSONB 写入值。
 * - `undefined` → `undefined`（update 时不修改该列）
 * - `null` 或空白字符串 → `Prisma.DbNull`（写入 SQL NULL）
 * - 非空 JSON 字符串 → 解析为对象并清洗 \u0000 后作为原生 JSONB 写入
 * - 普通对象 / 数组 → 清洗 \u0000 后直接作为原生 JSONB 写入
 */
export function toPrismaJsonInput(
  value: unknown,
): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput | undefined {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.DbNull;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return Prisma.DbNull;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed === null) return Prisma.DbNull;
      return stripNulChars(parsed) as Prisma.InputJsonValue;
    } catch {
      return Prisma.DbNull;
    }
  }
  return stripNulChars(value) as Prisma.InputJsonValue;
}

/**
 * 从 Prisma JSONB 列（或旧 mock 传入的 JSON 字符串）解析出强类型对象。
 */
export function parsePrismaJson<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return null;
    }
  }
  if (typeof value === "object") {
    return value as T;
  }
  return null;
}

/**
 * 将 Prisma JSONB 列（或旧 mock 字符串）序列化为 JSON 字符串，用于兼容要求 string 的外部 DTO/API 契约。
 */
export function prismaJsonToString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
}
