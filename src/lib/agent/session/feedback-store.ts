import prisma from "@/lib/prisma";
import {
  isAgentFeedbackTag,
  type AgentFeedbackInput,
  type AgentTurnFeedback,
} from "@/contracts/agent-feedback";

function toTurnFeedback(row: {
  userTurn: number;
  rating: string;
  tags: string[];
  comment: string | null;
}): AgentTurnFeedback {
  return {
    userTurn: row.userTurn,
    rating: row.rating === "down" ? "down" : "up",
    tags: row.tags.filter(isAgentFeedbackTag),
    ...(row.comment ? { comment: row.comment } : {}),
  };
}

/** 写入或撤销一轮反馈。会话不属于该用户时返回 false。 */
export async function saveAgentFeedback(
  sessionId: string,
  userId: string,
  input: AgentFeedbackInput,
): Promise<boolean> {
  const owned = await prisma.agentSession.findFirst({
    where: { id: sessionId, userId },
    select: { id: true },
  });
  if (!owned) return false;
  const key = { sessionId_userTurn_userId: { sessionId, userTurn: input.userTurn, userId } };
  if (input.rating === null) {
    await prisma.agentFeedback.deleteMany({
      where: { sessionId, userTurn: input.userTurn, userId },
    });
    return true;
  }
  // 赞不带原因；改成赞时清掉之前踩的原因
  const tags = input.rating === "down" ? [...new Set(input.tags ?? [])] : [];
  const comment = input.rating === "down" ? input.comment?.trim() || null : null;
  await prisma.agentFeedback.upsert({
    where: key,
    create: {
      sessionId,
      userId,
      userTurn: input.userTurn,
      rating: input.rating,
      tags,
      comment,
    },
    update: { rating: input.rating, tags, comment },
  });
  return true;
}

export async function listFeedbackBySession(
  sessionIds: string[],
  userId: string,
): Promise<Map<string, AgentTurnFeedback[]>> {
  const out = new Map<string, AgentTurnFeedback[]>();
  if (sessionIds.length === 0) return out;
  const rows = await prisma.agentFeedback.findMany({
    where: { sessionId: { in: sessionIds }, userId },
    orderBy: { userTurn: "asc" },
  });
  for (const row of rows) {
    const list = out.get(row.sessionId) ?? [];
    list.push(toTurnFeedback(row));
    out.set(row.sessionId, list);
  }
  return out;
}
