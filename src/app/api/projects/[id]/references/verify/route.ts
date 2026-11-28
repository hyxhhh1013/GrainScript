import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { callAINonStreaming, getAgentModelConfig } from "@/lib/ai";
import { validateBody } from "@/lib/api-validate";
import { verifyReferenceSchema } from "@/lib/validations";
import { getErrorMessage } from "@/lib/error-utils";
import type { ReferenceVerifyResult } from "@/contracts/references";

const VERIFY_SYSTEM_PROMPT = `你是严谨的科研论文审稿核查助手。
用户正在审读自己论文中的一句话（claim），并提供了所引用文献的摘要或原文片段（evidence）。
请严格基于给定文献内容，输出纯 JSON（不要输出 Markdown 代码块或多余文字），结构如下：
{
  "verdict": "supported" | "partial" | "unsupported",
  "reason": "用简洁中文 1-2 句话直接说明：该文献是否支撑正文这句话？若有夸大、范围偏移或细节不一致请明确指出。",
  "keyPoints": [
    "中文要点1（研究对象/方法）",
    "中文要点2（关键定量结果或发现）",
    "中文要点3（主要结论或意义）"
  ],
  "matchedQuote": "从原文中摘出最直接支撑或相关的 1 句原文（原语言，≤220字符；若无直接对应则留空字符串）"
}
规则：
- 只根据给定文献内容判断，禁止编造文献中未出现的数据或结论。
- 如果用户未提供 claim（为空），verdict 填 "supported"，reason 改为用一句话概括该文献的核心贡献。
- keyPoints 必须为 2-3 条精炼中文要点，每条 ≤60 字。`;

function parseVerifyJson(raw: string): ReferenceVerifyResult | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Partial<ReferenceVerifyResult>;
    const verdict =
      parsed.verdict === "supported" || parsed.verdict === "partial" || parsed.verdict === "unsupported"
        ? parsed.verdict
        : "partial";
    const reason = typeof parsed.reason === "string" && parsed.reason.trim()
      ? parsed.reason.trim()
      : "已完成核查，请结合下方原文片段确认细节。";
    const keyPoints = Array.isArray(parsed.keyPoints)
      ? parsed.keyPoints
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
          .slice(0, 4)
      : [];
    const matchedQuote =
      typeof parsed.matchedQuote === "string" && parsed.matchedQuote.trim()
        ? parsed.matchedQuote.trim().slice(0, 280)
        : undefined;
    return { verdict, reason, keyPoints, matchedQuote };
  } catch {
    return null;
  }
}

/**
 * POST /api/projects/:id/references/verify
 * 按需核查某条引用是否支撑当前正文论断，并提炼 3 条中文核心要点。
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: projectId } = await params;
    const userId = req.headers.get("x-user-id");
    if (!userId) return NextResponse.json({ error: "未登录" }, { status: 401 });

    const { data, errorResponse } = await validateBody(verifyReferenceSchema, await req.json());
    if (errorResponse) return errorResponse;

    const owned = await prisma.project.findFirst({
      where: { id: projectId, userId },
      select: { id: true },
    });
    if (!owned) return NextResponse.json({ error: "项目未找到" }, { status: 404 });

    const { provider, keyError } = getAgentModelConfig("writer");
    if (keyError) {
      return NextResponse.json({ error: keyError }, { status: 500 });
    }

    const userPrompt = [
      data.title ? `【参考文献标题】${data.title}` : "",
      data.claim ? `【正文引用句（claim）】${data.claim}` : "【正文引用句】未指定（请提炼核心要点）",
      `【文献原文/摘要片段（evidence）】\n${data.evidenceText.slice(0, 6000)}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const raw = await callAINonStreaming({
      provider,
      messages: [
        { role: "system", content: VERIFY_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.2,
      signal: req.signal,
    });

    const result = parseVerifyJson(raw);
    if (!result) {
      return NextResponse.json({ error: "AI 核查结果解析失败，请重试" }, { status: 502 });
    }

    return NextResponse.json(result);
  } catch (error: unknown) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}
