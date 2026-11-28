import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin/admin-auth";
import { success, notFound, badRequest } from "@/lib/admin/admin-response";
import { isAgentSessionSnapshot } from "@/contracts/agent-session";
import { normalizeUiTranscript } from "@/lib/agent/ui-transcript";
import { ADMIN_INTERRUPT_MESSAGE } from "@/lib/agent/session/external-interrupt";
import { listFeedbackBySession } from "@/lib/agent/session/feedback-store";
import { classifyLoopSessions, codeLabel, type LoopUiMessage } from "@/lib/ops/ops-loop-scan";

export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ id: string }> };

function toLoopUiMessages(transcript: ReturnType<typeof normalizeUiTranscript>): LoopUiMessage[] {
  const out: LoopUiMessage[] = [];
  for (const m of transcript) {
    if (m.kind === "user") out.push({ kind: "user", text: m.text });
    else if (m.kind === "action") out.push({ kind: "action", tool: m.tool, params: m.params });
    else if (m.kind === "observation") out.push({ kind: "observation", tool: m.tool, error: m.error });
  }
  return out;
}

/** GET — 会话详情（含快照概要、用户单轮反馈与空转病码） */
export async function GET(req: NextRequest, ctx: RouteCtx) {
  const { id } = await ctx.params;
  const { error } = await requireAdmin(req);
  if (error) return error;

  const row = await prisma.agentSession.findUnique({
    where: { id },
    include: { user: { select: { name: true } } },
  });
  if (!row) return notFound("会话不存在");

  let projectTitle: string | null = null;
  if (row.projectId) {
    const project = await prisma.project.findUnique({
      where: { id: row.projectId },
      select: { title: true },
    });
    projectTitle = project?.title ?? null;
  }

  const snap = isAgentSessionSnapshot(row.snapshot) ? row.snapshot : null;
  const transcript = snap?.uiTranscript ? normalizeUiTranscript(snap.uiTranscript) : [];
  const lastSummary = [...transcript].reverse().find((m) => m.kind === "summary");
  const feedbackMap = await listFeedbackBySession([row.id], row.userId).catch(() => new Map());
  const feedback = feedbackMap.get(row.id) ?? [];

  const [loopClassified] = classifyLoopSessions([
    {
      id: row.id,
      status: row.status,
      updatedAt: row.updatedAt.toISOString(),
      errorMessage: row.errorMessage,
      error: snap?.error ?? null,
      iteration: snap?.iteration ?? 0,
      toolCallCount: snap?.toolCallCount ?? 0,
      ui: toLoopUiMessages(transcript),
      toolTrace: (snap?.toolTrace ?? []).map((t) => ({
        tool: t.tool,
        via: t.via,
        reason: t.reason,
      })),
    },
  ]);
  const allCodes = new Set<string>([
    ...(loopClassified?.codes ?? []),
    ...(loopClassified?.turns.flatMap((t) => t.codes) ?? []),
  ]);
  const loopCodes = [...allCodes].map((code) => ({ code, label: codeLabel(code) }));

  return success({
    id: row.id,
    userId: row.userId,
    userName: row.user?.name ?? undefined,
    projectId: row.projectId,
    projectTitle,
    directionSlug: row.directionSlug,
    goal: row.goal,
    status: row.status as "running" | "interrupted" | "completed" | "error",
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    iteration: snap?.iteration ?? 0,
    toolCallCount: snap?.toolCallCount ?? 0,
    uiTranscript: transcript,
    toolTrace: snap?.toolTrace ?? [],
    turnDigest: snap?.turnDigest ?? [],
    intentKind: snap?.intentKind ?? null,
    plan: snap?.plan ?? null,
    error: snap?.error ?? null,
    summary: lastSummary?.kind === "summary" ? lastSummary.summary : null,
    feedback,
    loopCodes,
  });
}

/** PATCH — 强制中断 running 会话（status → interrupted） */
export async function PATCH(req: NextRequest, ctx: RouteCtx) {
  const { id } = await ctx.params;
  const { error } = await requireAdmin(req);
  if (error) return error;

  const body = await req.json().catch(() => null);
  if (body?.action !== "interrupt") return badRequest("仅支持 action=interrupt");

  const result = await prisma.agentSession.updateMany({
    where: { id, status: "running" },
    data: { status: "interrupted", errorMessage: ADMIN_INTERRUPT_MESSAGE },
  });
  if (result.count === 0) return badRequest("会话不存在或不在运行中");
  return success(undefined, "已强制中断");
}
