import { NextRequest } from "next/server";
import { listOpsFeedback } from "@/lib/ops/ops-queries";
import { clampQueryInt, runOps } from "@/lib/ops/ops-http";

export const dynamic = "force-dynamic";

/** GET /api/ops/feedback?rating=down|up|all&days=&limit= — 最近用户反馈（默认只看踩）。 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const ratingRaw = searchParams.get("rating") ?? "down";
  const rating = ratingRaw === "up" || ratingRaw === "down" ? ratingRaw : undefined;
  return runOps(req, () =>
    listOpsFeedback({
      rating,
      days: clampQueryInt(searchParams.get("days"), 14, 90),
      limit: clampQueryInt(searchParams.get("limit"), 50, 200),
    }),
  );
}
