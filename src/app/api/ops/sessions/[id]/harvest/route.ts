import { NextRequest, NextResponse } from "next/server";
import { requireOps } from "@/lib/ops/ops-auth";
import { isOpsSessionId, opsJson } from "@/lib/ops/ops-http";
import { getOpsSessionHarvest } from "@/lib/ops/ops-queries";

export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ id: string }> };

/** GET /api/ops/sessions/:id/harvest — 评测采集：按用户轮切开的整份会话（id 已哈希）。 */
export async function GET(req: NextRequest, ctx: RouteCtx) {
  const denied = requireOps(req);
  if (denied) return denied;

  const { id } = await ctx.params;
  if (!isOpsSessionId(id)) {
    return NextResponse.json(
      { success: false, error: "会话 id 无效" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const session = await getOpsSessionHarvest(id);
    if (!session) {
      return NextResponse.json(
        { success: false, error: "会话不存在" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return opsJson(session);
  } catch {
    return NextResponse.json(
      { success: false, error: "运维查询失败" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
