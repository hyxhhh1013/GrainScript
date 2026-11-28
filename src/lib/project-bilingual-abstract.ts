import type { BilingualAbstract } from "@/contracts/bilingual-abstract";
import { parsePaperPassport } from "@/contracts/paper-passport";
import prisma from "@/lib/prisma";
import { toPrismaJsonInput } from "@/lib/prisma-json";
import { syncProjectPaperPassport } from "@/lib/project-paper-passport-sync";

/** 主语言写入 Project.abstract，双语写入 Passport.abstractSnapshot */
export async function persistBilingualAbstract(
  projectId: string,
  bilingual: BilingualAbstract,
  primaryLanguage: "zh" | "en",
): Promise<void> {
  const primary = primaryLanguage === "en" ? bilingual.en : bilingual.zh;

  const existing = await prisma.project.findUnique({
    where: { id: projectId },
    select: { paperPassport: true },
  });
  const passport = parsePaperPassport(existing?.paperPassport ?? null);

  if (passport) {
    passport.abstractSnapshot = {
      chars: primary.replace(/\s+/g, "").length,
      updatedAt: bilingual.generatedAt,
      zh: bilingual.zh,
      en: bilingual.en,
    };
    passport.updatedAt = bilingual.generatedAt;
    await prisma.project.update({
      where: { id: projectId },
      data: {
        abstract: primary,
        paperPassport: toPrismaJsonInput(passport),
      },
    });
  } else {
    await prisma.project.update({
      where: { id: projectId },
      data: { abstract: primary },
    });
  }

  try {
    await syncProjectPaperPassport(projectId);
  } catch {
    /* ignore */
  }
}
