import { NextRequest, NextResponse } from "next/server";
import { createLogger } from "@/lib/logger";
import { getErrorMessage } from "@/lib/error-utils";
import { validateBody } from "@/lib/api-validate";
import { agentFeedbackSchema } from "@/lib/validations";
import { isAgentEnabled } from "@/lib/agent";
import { saveAgentFeedback } from "@/lib/agent/session/feedback-store";

const log = createLogger("api/agent/sessions/feedback");

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

/** POST /api/agent/sessions/:id/feedback — 对某一轮回复点赞 / 踩（rating=null 撤销） */
export async function POST(req: NextRequest, ctx: RouteCtx) {
  if (!isAgentEnabled()) {
    return NextResponse.json(
      { error: "Agent 功能未启用，请设置 AGENT_ENABLED=1" },
      { status: 503 },
    );
  }

  try {
    const userId = req.headers.get("x-user-id");
    if (!userId) {
      return NextResponse.json({ error: "未授权" }, { status: 401 });
    }
    const { id } = await ctx.params;
    const raw: unknown = await req.json().catch(() => null);
    const { data, errorResponse } = await validateBody(agentFeedbackSchema, raw);
    if (errorResponse) return errorResponse;

    const saved = await saveAgentFeedback(id, userId, data);
    if (!saved) {
      return NextResponse.json({ error: "会话不存在" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    log.fail("save feedback failed", error);
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}
