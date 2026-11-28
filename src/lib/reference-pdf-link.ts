/**
 * 外部导入的参考文献带摘要，但 ReferenceSource 往往没挂知识库 PDF。
 * 引用弹窗按 DOI 回查 size>0 的 .pdf，命中后把文件名写回 ReferenceSource。
 */

import { normalizeBibliographyDoi } from "@/lib/bib-import/doi";
import prisma from "@/lib/prisma";
import { parsePrismaJson } from "@/lib/prisma-json";

export interface KnowledgePdfCandidate {
  name: string;
  category: string;
  size: number;
  chunkCount: number;
  bibDoi?: string | null;
}

export interface KnowledgePdfHit {
  name: string;
  category: string;
}

export function isKnowledgePdfName(name: string | null | undefined): boolean {
  return Boolean(name?.trim().toLowerCase().endsWith(".pdf"));
}

/** 归一化标题以便做确定性对比（去标点、空白、全半角差异与大小写） */
export function normalizeTitleForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/\.pdf$/i, "")
    .replace(/[\s\p{P}\p{S}_]+/gu, "")
    .trim();
}

/** 从引用原文或文件名直接按 basename 回查知识库 PDF */
export async function findKnowledgePdfByFilename(
  rawName: string,
): Promise<KnowledgePdfHit | null> {
  const cleaned = rawName.replace(/^\[[\d]+\]\s*/, "").trim();
  if (!isKnowledgePdfName(cleaned)) return null;
  const leaf = cleaned.replace(/\\/g, "/").split("/").pop()?.trim() || cleaned;

  const exact = await prisma.knowledgeFile.findFirst({
    where: {
      size: { gt: 0 },
      OR: [{ name: cleaned }, { name: leaf }, { name: { endsWith: `/${leaf}` } }],
    },
    orderBy: [{ chunkCount: "desc" }, { size: "desc" }],
    select: { name: true, category: true },
  });
  return exact ? { name: exact.name, category: exact.category } : null;
}

/** 按标题回查知识库 PDF（用于无 DOI 的中文文献或未建 ReferenceSource 映射的 GB/T 文献） */
export async function findKnowledgePdfByTitle(
  rawTitle: string,
): Promise<KnowledgePdfHit | null> {
  const title = rawTitle.trim();
  const norm = normalizeTitleForMatch(title);
  // 太短容易误挂
  if (norm.length < 8) return null;

  // 取一个有区分度的查询片段缩小数据库扫描范围
  const probe = title.length > 24 ? title.slice(0, 24).trim() : title;
  const likeProbe = `%${probe}%`;
  const rows = await prisma.$queryRaw<
    Array<{ name: string; category: string; size: number; chunkCount: number; bib: unknown }>
  >`
    SELECT name, category, size, "chunkCount", bib
    FROM "KnowledgeFile"
    WHERE size > 0
      AND name ILIKE '%.pdf'
      AND (name ILIKE ${likeProbe} OR bib->>'title' ILIKE ${likeProbe})
    LIMIT 25
  `;

  const hits: KnowledgePdfCandidate[] = [];
  for (const row of rows) {
    const bib = parsePrismaJson<{ title?: string }>(row.bib);
    const bibTitle = bib?.title ?? "";
    const normBibTitle = bibTitle ? normalizeTitleForMatch(bibTitle) : "";
    const normName = normalizeTitleForMatch(row.name);

    const exactBib = normBibTitle.length >= 8 && normBibTitle === norm;
    const strongContains =
      norm.length >= 12 &&
      (normName.includes(norm) || (normBibTitle.length >= 12 && normBibTitle.includes(norm)));

    if (exactBib || strongContains) {
      hits.push({
        name: row.name,
        category: row.category,
        size: row.size,
        chunkCount: row.chunkCount,
      });
    }
  }

  hits.sort((a, b) => b.chunkCount - a.chunkCount || b.size - a.size);
  const best = hits[0];
  return best ? { name: best.name, category: best.category } : null;
}

/** 同一 DOI 多条时优先已索引（chunkCount），其次文件更大。 */
export function pickKnowledgePdf(
  doi: string,
  rows: KnowledgePdfCandidate[],
): KnowledgePdfHit | null {
  const canon = normalizeBibliographyDoi(doi);
  if (!canon) return null;
  const hits = rows.filter((row) => {
    if (row.size <= 0 || !isKnowledgePdfName(row.name)) return false;
    return normalizeBibliographyDoi(row.bibDoi) === canon;
  });
  hits.sort((a, b) => b.chunkCount - a.chunkCount || b.size - a.size);
  const best = hits[0];
  return best ? { name: best.name, category: best.category } : null;
}

export async function findKnowledgePdfByDoi(doi: string): Promise<KnowledgePdfHit | null> {
  const canon = normalizeBibliographyDoi(doi);
  if (!canon) return null;
  const likeCanon = `%${canon}%`;
  const rows = await prisma.$queryRaw<
    Array<{ name: string; category: string; size: number; chunkCount: number; bib: unknown }>
  >`
    SELECT name, category, size, "chunkCount", bib
    FROM "KnowledgeFile"
    WHERE size > 0
      AND bib IS NOT NULL
      AND (bib->>'doi' ILIKE ${likeCanon} OR bib::text ILIKE ${likeCanon})
    LIMIT 20
  `;
  const candidates: KnowledgePdfCandidate[] = [];
  for (const row of rows) {
    const bib = parsePrismaJson<{ doi?: string }>(row.bib);
    const bibDoi = bib?.doi ?? null;
    candidates.push({
      name: row.name,
      category: row.category,
      size: row.size,
      chunkCount: row.chunkCount,
      bibDoi,
    });
  }
  return pickKnowledgePdf(canon, candidates);
}

export async function upsertReferencePdfSource(input: {
  projectId: string;
  refIndex: number;
  sourceName: string;
  category?: string;
  citation?: string;
}): Promise<void> {
  const sourceName = input.sourceName.trim();
  if (!isKnowledgePdfName(sourceName)) return;
  await prisma.referenceSource.upsert({
    where: { projectId_refIndex: { projectId: input.projectId, refIndex: input.refIndex } },
    update: {
      sourceName,
      category: input.category ?? "",
      citation: input.citation ?? "",
    },
    create: {
      projectId: input.projectId,
      refIndex: input.refIndex,
      sourceName,
      category: input.category ?? "",
      citation: input.citation ?? "",
    },
  });
}
