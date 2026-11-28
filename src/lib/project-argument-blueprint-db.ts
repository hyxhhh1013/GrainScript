import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { prismaJsonToString, toPrismaJsonInput } from "@/lib/prisma-json";

export async function readArgumentBlueprint(projectId: string): Promise<string | null> {
  const row = await prisma.project.findUnique({
    where: { id: projectId },
    select: { argumentBlueprint: true },
  });
  return prismaJsonToString(row?.argumentBlueprint) ?? null;
}

export async function writeArgumentBlueprint(
  projectId: string,
  value: string | Record<string, unknown> | null,
): Promise<void> {
  await prisma.project.update({
    where: { id: projectId },
    data: { argumentBlueprint: toPrismaJsonInput(value) },
  });
}

export async function writeArgumentBlueprintTx(
  tx: Prisma.TransactionClient,
  projectId: string,
  value: string | Record<string, unknown> | null,
): Promise<void> {
  await tx.project.update({
    where: { id: projectId },
    data: { argumentBlueprint: toPrismaJsonInput(value) },
  });
}
