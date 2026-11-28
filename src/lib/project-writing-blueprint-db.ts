import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { prismaJsonToString, toPrismaJsonInput } from "@/lib/prisma-json";

/** 读取项目写作蓝图（返回 JSON 字符串以兼容上层契约） */
export async function readWritingBlueprint(projectId: string): Promise<string | null> {
  const row = await prisma.project.findUnique({
    where: { id: projectId },
    select: { writingBlueprint: true },
  });
  return prismaJsonToString(row?.writingBlueprint) ?? null;
}

/** 写入写作蓝图（null 表示清空，底层存原生 JSONB） */
export async function writeWritingBlueprint(
  projectId: string,
  value: string | Record<string, unknown> | null,
): Promise<void> {
  await prisma.project.update({
    where: { id: projectId },
    data: { writingBlueprint: toPrismaJsonInput(value) },
  });
}

/** 事务内写入 writingBlueprint */
export async function writeWritingBlueprintTx(
  tx: Prisma.TransactionClient,
  projectId: string,
  value: string | Record<string, unknown> | null,
): Promise<void> {
  await tx.project.update({
    where: { id: projectId },
    data: { writingBlueprint: toPrismaJsonInput(value) },
  });
}
