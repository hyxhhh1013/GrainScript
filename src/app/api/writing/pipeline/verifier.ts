import { localRAG } from "@/lib/rag";
import { collectCitationFirstAppearance } from "@/lib/reference-reorder";
import { callAI, getAgentModelConfig, streamAIResponse } from "@/lib/ai";
import { buildVerifierSystemPrompt, buildVerifierPrompt } from "@/lib/prompts";
import { getActiveWritingCount, getWritingMaxConcurrent } from "@/lib/writing-concurrency";
import {
  formatVerificationIssuesForRefiner,
  hasActionableVerificationIssues,
  parseVerificationReport,
  type VerificationReport,
} from "@/contracts/writing-verification";
import type { PreparedWritingContext, WritingPipelineEmit } from "../types";

/** verifier 流式进度标记：〔进度 n/N〕 */
const PROGRESS_MARKER_GLOBAL = /〔进度\s*(\d+)\s*\/\s*(\d+)\s*〕/g;

/** 从累积报告文本提取所有进度标记；无则空数组 */
export function findVerificationProgressMarkers(
  content: string,
): Array<{ checked: number; total: number }> {
  const out: Array<{ checked: number; total: number }> = [];
  for (const m of content.matchAll(PROGRESS_MARKER_GLOBAL)) {
    out.push({ checked: Number(m[1]), total: Number(m[2]) });
  }
  return out;
}

/** 从报告文本移除进度标记（防止污染 verificationReport） */
export function stripProgressMarkers(content: string): string {
  return content.replace(PROGRESS_MARKER_GLOBAL, "");
}

/**
 * 计算累积剥离后报告的可发射增量。
 * 若报告尾部有未完成的 `〔进度` 前缀，则暂存不发射（等补全后 strip 掉）。
 */
export function computeCleanEmission(
  strippedReport: string,
  lastEmitted: number,
): { delta: string; nextEmitted: number } {
  const tail = strippedReport.match(/(〔进度\s*[\d\s/]*)$/);
  const holdLen = tail ? tail[1].length : 0;
  const cleanEnd = strippedReport.length - holdLen;
  return {
    delta: strippedReport.slice(lastEmitted, cleanEnd),
    nextEmitted: cleanEnd,
  };
}

function resolveVerifierMaxFullSources(): number {
  const raw = process.env.WRITING_VERIFIER_MAX_FULL_SOURCES;
  if (raw !== undefined && raw.trim() !== "") {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n >= 0) {
      if (n === 0) return 0;
      const underLoad =
        getActiveWritingCount() >= getWritingMaxConcurrent();
      return underLoad ? Math.min(2, n) : n;
    }
  }
  const underLoad = getActiveWritingCount() >= getWritingMaxConcurrent();
  return underLoad ? 2 : 5;
}

/** 识别并截断学术论文末尾的参考文献区（仅当标题出现在正文后半段时生效） */
function stripTrailingReferences(fullText: string): string {
  const minPos = Math.floor(fullText.length * 0.45);
  const re = /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?(?:references|bibliography|参考文献)\s*(?:\n|$)/gi;
  let cutPos = -1;
  for (const m of fullText.matchAll(re)) {
    if (typeof m.index === "number" && m.index >= minPos) {
      cutPos = m.index;
    }
  }
  return cutPos > 0 ? fullText.slice(0, cutPos).trimEnd() : fullText;
}

/** 从草稿中抽取引用了 [citationIdx] 的句子关键词（用于定位原文正文段落） */
function extractCitationContextTerms(draft: string, citationIdx: number): string[] {
  const sentences = draft
    .split(/(?:[。！？!?\n]|(?<!\d)\.(?!\d))+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const citedSentences: string[] = [];
  for (const sentence of sentences) {
    const matches = sentence.matchAll(/\[(\d+(?:\s*[-–,，]\s*\d+)*)\]/g);
    let hit = false;
    for (const m of matches) {
      const parts = m[1].split(/[,，]/);
      for (const p of parts) {
        const range = p.trim().match(/^(\d+)\s*[-–]\s*(\d+)$/);
        if (range) {
          const lo = Number(range[1]);
          const hi = Number(range[2]);
          if (citationIdx >= lo && citationIdx <= hi) {
            hit = true;
            break;
          }
        } else if (Number(p.trim()) === citationIdx) {
          hit = true;
          break;
        }
      }
      if (hit) break;
    }
    if (hit) citedSentences.push(sentence);
  }
  if (citedSentences.length === 0) return [];

  const text = citedSentences.join(" ");
  const terms = new Set<string>();
  for (const w of text.match(/[A-Za-z0-9][A-Za-z0-9._%-]{1,}/g) ?? []) {
    if (w.length >= 3 || /[%._]/.test(w)) {
      terms.add(w.toLowerCase());
    }
  }
  for (const seg of text.match(/[\u4e00-\u9fa5]{2,}/g) ?? []) {
    if (seg.length <= 4) {
      terms.add(seg);
    } else {
      for (let i = 0; i <= seg.length - 2; i += 2) {
        terms.add(seg.slice(i, i + 2));
      }
    }
  }
  return [...terms].slice(0, 40);
}

/**
 * 为核查阶段抽取文献正文摘录：
 * 1. 先剔除文末 References / 参考文献表（避免把核查窗口浪费在参考文献列表）；
 * 2. 保留开头背景/摘要段，再按草稿中引用该文献的句子关键词挑选正文里最相关的片段。
 */
export function extractVerifierSourceExcerpt(
  fullText: string,
  initialDraft: string,
  citationIdx: number,
  maxChars = 2400,
): string {
  const body = stripTrailingReferences(fullText).trim();
  if (body.length <= maxChars) return body;

  const headLen = Math.min(700, Math.floor(maxChars * 0.3));
  const head = body.slice(0, headLen).trimEnd();
  const rest = body.slice(headLen);
  const terms = extractCitationContextTerms(initialDraft, citationIdx);

  const windowSize = 550;
  const step = 450;
  const segments: Array<{ start: number; text: string; score: number }> = [];
  for (let pos = 0; pos < rest.length; pos += step) {
    const text = rest.slice(pos, pos + windowSize).trim();
    if (!text) continue;
    const lower = text.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (lower.includes(term)) score += term.length >= 4 ? 2 : 1;
    }
    segments.push({ start: pos, text, score });
  }

  const budget = maxChars - head.length - 32;
  const picked: Array<{ start: number; text: string }> = [];
  let used = 0;

  const ranked = [...segments].sort((a, b) => b.score - a.score || a.start - b.start);
  const hasKeywordHits = ranked.some((s) => s.score > 0);

  if (hasKeywordHits) {
    for (const seg of ranked) {
      if (seg.score <= 0) break;
      if (picked.some((p) => Math.abs(p.start - seg.start) < windowSize * 0.6)) continue;
      if (used + seg.text.length + 12 > budget) continue;
      picked.push({ start: seg.start, text: seg.text });
      used += seg.text.length + 12;
      if (picked.length >= 3) break;
    }
  }

  if (picked.length === 0) {
    // 无关键词命中时，取正文前中段而非文末
    const fallbackText = rest.slice(0, Math.max(0, budget)).trim();
    return fallbackText ? `${head}\n${fallbackText}` : head;
  }

  picked.sort((a, b) => a.start - b.start);
  return `${head}\n…[正文相关片段]…\n${picked.map((p) => p.text).join("\n…\n")}`;
}

export interface VerifierPhaseResult {
  verificationReport: string;
  failedVerificationIssues: boolean;
  structuredReport: VerificationReport;
}

export async function runVerifierPhase(
  initialDraft: string,
  prepared: PreparedWritingContext,
  emit: WritingPipelineEmit,
  userId: string | undefined,
  signal: AbortSignal,
  projectMode?: "review" | "research",
): Promise<VerifierPhaseResult> {
  const { contextText, globalReferenceInfo, referencesByIndex } = prepared;

  emit({ type: "status", status: "verifying" });

  const citedIndices = collectCitationFirstAppearance(initialDraft, referencesByIndex.length);
  const maxFullSources = resolveVerifierMaxFullSources();
  const fullSourceChunks: string[] = [];
  const citedList = citedIndices.filter((idx) => referencesByIndex[idx - 1]);
  if (maxFullSources > 0 && citedList.length > 0) {
    emit({
      type: "pipeline_step",
      step: "verifying",
      status: "running",
      detail: `并行加载引用原文（共 ${citedList.length} 篇）…`,
    });
    const loaded = await Promise.all(
      citedList.map(async (idx) => {
        const sourceName = referencesByIndex[idx - 1]!;
        const fullText = await localRAG.getFullText(sourceName);
        return { idx, sourceName, fullText };
      }),
    );
    let sourceIdx = 0;
    for (const item of loaded) {
      if (!item.fullText) continue;
      sourceIdx++;
      if (sourceIdx <= maxFullSources) {
        const trimmed = extractVerifierSourceExcerpt(item.fullText, initialDraft, item.idx);
        fullSourceChunks.push(`=== [${item.idx}] ${item.sourceName} 正文摘录 ===\n${trimmed}`);
      } else {
        fullSourceChunks.push(`=== [${item.idx}] ${item.sourceName} 摘要 ===\n${item.fullText.slice(0, 300)}…`);
      }
    }
  } else if (citedList.length > 0) {
    emit({
      type: "info",
      info: "系统负载较高，核查阶段跳过引用全文加载，仅基于检索摘要审查",
    });
  }

  const verifierPrompt = buildVerifierPrompt({
    contextText,
    content: initialDraft,
    globalReferenceInfo,
    fullSourceTexts: fullSourceChunks.length > 0 ? fullSourceChunks.join("\n\n") : undefined,
    projectMode,
  });

  let verificationReport = "";
  const { provider: verifierProvider, keyError: verifierKeyError } = getAgentModelConfig("verifier");
  const actualVerifierProvider = verifierKeyError ? "deepseek" : verifierProvider;

  if (actualVerifierProvider !== getAgentModelConfig("writer").provider) {
    emit({
      type: "info",
      info: `使用 ${actualVerifierProvider === "zhipu" ? "智谱AI" : "DeepSeek"} 进行独立验证`,
    });
  }

  emit({
    type: "pipeline_step",
    step: "verifying",
    status: "running",
    detail: "独立 AI 正在核查引用真实性...",
  });

  try {
    const verifierResponse = await callAI({
      userId,
      provider: actualVerifierProvider,
      messages: [
        { role: "system", content: buildVerifierSystemPrompt("full", projectMode) },
        { role: "user", content: verifierPrompt },
      ],
      signal,
      timeoutMs: 180_000,
      disableThinking: process.env.WRITING_VERIFIER_THINKING !== "1",
    });

    let lastChecked = -1;
    let cleanEmitted = 0;
    if (verifierResponse.ok && verifierResponse.body) {
      for await (const chunk of streamAIResponse(verifierResponse, signal, 180_000)) {
        if (chunk.content) {
          verificationReport += chunk.content;
          for (const m of findVerificationProgressMarkers(verificationReport)) {
            if (m.checked > lastChecked) {
              lastChecked = m.checked;
              emit({ type: "verification_progress", checked: m.checked, total: m.total });
            }
          }
          verificationReport = stripProgressMarkers(verificationReport);
          const { delta, nextEmitted } = computeCleanEmission(verificationReport, cleanEmitted);
          cleanEmitted = nextEmitted;
          if (delta) emit({ type: "verification", verification: delta });
        }
      }
    }
  } catch (e: unknown) {
    const reason = e instanceof DOMException && e.name === "AbortError" ? "核查超时" : "核查失败";
    verificationReport = `核查请求${reason}，跳过自动审查。`;
    emit({ type: "verification", verification: verificationReport });
  }

  const structuredReport = parseVerificationReport(verificationReport);
  emit({ type: "review_report", report: structuredReport });

  const failedVerificationIssues = hasActionableVerificationIssues(structuredReport);

  const feedbackForRefine = failedVerificationIssues
    ? formatVerificationIssuesForRefiner(structuredReport)
    : structuredReport.summary;

  emit({
    type: "pipeline_step",
    step: "verifying",
    status: "done",
    detail: failedVerificationIssues
      ? `发现问题 ${structuredReport.issues.length} 条`
      : "核查通过",
  });

  return {
    verificationReport: feedbackForRefine || verificationReport,
    failedVerificationIssues,
    structuredReport,
  };
}
