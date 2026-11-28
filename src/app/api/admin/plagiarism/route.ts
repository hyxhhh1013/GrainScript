import { NextRequest } from "next/server";
import { RiskLevel, type Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin/admin-auth";
import { paginated } from "@/lib/admin/admin-response";
import { parseListParams } from "@/lib/admin/admin-response";

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin(req);
  if (error) return error;

  const { searchParams } = new URL(req.url);
  const params = parseListParams(searchParams);

  const where: Prisma.PlagiarismCheckWhereInput = {};
  if (params.projectId) where.projectId = params.projectId;
  if (params.risk && Object.values(RiskLevel).includes(params.risk as RiskLevel)) {
    where.overallRisk = params.risk as RiskLevel;
  }
  if (params.q) where.title = { contains: params.q };

  const [checks, total] = await Promise.all([
    prisma.plagiarismCheck.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: ((params.page ?? 1) - 1) * (params.pageSize ?? 20),
      take: params.pageSize ?? 20,
      select: {
        id: true, projectId: true, title: true, status: true,
        maxSimilarity: true, overallRisk: true, createdAt: true,
        _count: { select: { matches: true } },
      },
    }),
    prisma.plagiarismCheck.count({ where }),
  ]);

  return paginated(
    checks.map(c => ({
      id: c.id, projectId: c.projectId, title: c.title, status: c.status,
      maxSimilarity: c.maxSimilarity, overallRisk: c.overallRisk,
      matchCount: c._count.matches,
      createdAt: c.createdAt.toISOString(),
    })),
    total,
    params,
  );
}
