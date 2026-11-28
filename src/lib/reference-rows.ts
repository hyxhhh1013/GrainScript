import prisma from "@/lib/prisma";
import { applyReferencePatchOps } from "@/lib/project-references";
import type { ReferenceEvidenceMeta } from "@/contracts/project";
import { canonicalizeLiteratureDoi } from "@/lib/literature-hit-quality";

export type ReferenceRowLite = {
  order: number;
  content: string;
  doi: string | null;
  title: string | null;
  abstract: string | null;
  openAccessUrl: string | null;
  externalSource: string | null;
};

/** 读取参考文献行（含 DOI / 摘要等证据元数据） */
export async function findReferenceRowsLite(
  projectId: string,
  userId?: string,
): Promise<ReferenceRowLite[]> {
  const whereProject =
    userId != null
      ? { projectId, project: { userId } }
      : { projectId };

  const rows = await prisma.reference.findMany({
    where: whereProject,
    orderBy: { order: "asc" },
    select: {
      order: true,
      content: true,
      doi: true,
      title: true,
      abstract: true,
      openAccessUrl: true,
      externalSource: true,
    },
  });

  return rows.map((row) => {
    let doi = row.doi;
    if (!doi) {
      const m =
        row.content.match(/DOI:\s*(10\.\S+)/i) ||
        row.content.match(/\b(10\.\d{4,}\/[^\s]+)/i);
      if (m?.[1]) {
        doi = m[1].replace(/[.,;]+$/, "");
      }
    }
    return { ...row, doi };
  });
}

/** 仅 content + 解析/DB 得到的 DOI，供导入去重 */
export async function loadReferenceDedupKeys(projectId: string): Promise<{
  contents: Set<string>;
  dois: Set<string>;
}> {
  const rows = await findReferenceRowsLite(projectId);
  return {
    contents: new Set(rows.map((r) => r.content.trim())),
    dois: new Set(
      rows
        .map((r) => canonicalizeLiteratureDoi(r.doi))
        .filter((d): d is string => Boolean(d)),
    ),
  };
}

/** 事务内写入参考文献及证据元数据 */
export async function createReferenceWithEvidence(
  projectId: string,
  content: string,
  meta: ReferenceEvidenceMeta,
  index?: number,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await applyReferencePatchOps(tx, projectId, [
      {
        op: "create",
        content,
        ...(index !== undefined ? { index } : {}),
        meta,
      },
    ]);
  });
}
