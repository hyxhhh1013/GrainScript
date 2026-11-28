import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { validateBody } from "@/lib/api-validate";
import { requireOps } from "@/lib/ops/ops-auth";
import { opsJson } from "@/lib/ops/ops-http";
import { appendOpsAudit } from "@/lib/ops/ops-audit";
import { localRAG } from "@/lib/rag";
import { searchWritingRagChunks } from "@/services/writing-context";

export const dynamic = "force-dynamic";

const ragSearchSchema = z.object({
  query: z.string().trim().min(1).max(1000),
  category: z.string().trim().max(80).optional(),
  limit: z.number().int().min(1).max(30).optional(),
  maxPerSource: z.number().int().min(1).max(6).optional(),
  paperFirst: z.boolean().optional(),
  mode: z.enum(["raw", "writing"]).optional(),
  title: z.string().trim().max(300).optional(),
  section: z.string().trim().max(60).optional(),
  skipClaimRerank: z.boolean().optional(),
});

/** POST /api/ops/rag-search — 在线上真实索引上跑一次只读 RAG 检索，返回命中列表与耗时。 */
export async function POST(req: NextRequest) {
  const denied = requireOps(req);
  if (denied) return denied;

  const body: unknown = await req.json().catch(() => null);
  const parsed = await validateBody(ragSearchSchema, body);
  if (parsed.errorResponse) return parsed.errorResponse;

  const {
    query,
    category,
    limit = 10,
    maxPerSource = 2,
    paperFirst = true,
    mode = "raw",
    title,
    section,
    skipClaimRerank = false,
  } = parsed.data;

  const t0 = Date.now();
  try {
    let chunks;
    if (mode === "writing") {
      const searched = await searchWritingRagChunks({
        title: title || query.slice(0, 60),
        section: section || "results",
        context: query,
        claims: [query],
        skipClaimRerank,
      });
      chunks = searched.chunks.slice(0, limit);
    } else {
      chunks = await localRAG.search(query, {
        ...(category ? { category } : {}),
        limit,
        maxPerSource,
        paperFirst,
        paperLimit: 12,
      });
    }
    const elapsedMs = Date.now() - t0;

    const uniqueSources: string[] = [];
    const hits = chunks.map((c, idx) => {
      const source = c.metadata?.source || "";
      if (source && !uniqueSources.includes(source)) uniqueSources.push(source);
      return {
        rank: idx + 1,
        source,
        category: c.metadata?.category || "",
        ...(c.metadata?.section ? { section: c.metadata.section } : {}),
        ...(c.metadata?.claimVerdict ? { claimVerdict: c.metadata.claimVerdict } : {}),
        snippet: (c.content || "").replace(/\s+/g, " ").trim().slice(0, 180),
      };
    });

    await appendOpsAudit({
      action: "rag_search",
      ok: true,
      detail: `${mode} ${category || "all"} ${elapsedMs}ms hits=${hits.length} q=${query.slice(0, 80)}`,
    });

    return opsJson({
      mode,
      query,
      category: category || null,
      elapsedMs,
      totalChunks: hits.length,
      uniqueSourceCount: uniqueSources.length,
      uniqueSources,
      hits,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "RAG 检索失败";
    await appendOpsAudit({
      action: "rag_search",
      ok: false,
      detail: `${message}: ${query.slice(0, 120)}`,
    });
    return NextResponse.json(
      { success: false, error: message },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
