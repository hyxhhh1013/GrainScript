"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { stripDataClaimTags } from "@/lib/abstract-utils";
import { getErrorMessage } from "@/lib/error-utils";
import type { PlagiarismCheckResult, PlagiarismMatchResult, PlagiarismMatchType, RewriteSuggestion } from "@/contracts/plagiarism";
import type { FixableReviewReport, ReviewDimension } from "@/contracts/review";
import type { ReviewRoundStatus } from "@/contracts/review-rounds";
import { displayedOverlap } from "@/lib/plagiarism-coverage";
import {
  applyAcceptedRewritesToSections,
  placeMatchesInContent,
  presentMatchDetail,
} from "@/lib/plagiarism-utils";
import { anchorReviewReport, buildCheckContentFromSections, type AnchoredReviewIssue, type QualitySection } from "@/lib/quality-sections";
import { ReviewIssueCard } from "@/components/shared/review/review-issue-card";
import { rewriteMatch, updateRewriteSuggestion } from "@/services/plagiarism";
import { QualityCheckProgress } from "@/components/shared/quality/quality-progress";
import {
  MATCH_TYPE_LABELS,
  STRATEGY_LABELS,
} from "@/components/shared/plagiarism/constants";
import type { PlagiarismStage } from "@/hooks/use-plagiarism-check";

const FILTERS: Array<{ id: "all" | PlagiarismMatchType; label: string }> = [
  { id: "all", label: "全部" },
  { id: "self", label: "自引" },
  { id: "cross", label: "跨项目" },
  { id: "local", label: "知识库" },
  { id: "web", label: "联网" },
];

function highlightClass(risk: PlagiarismMatchResult["riskLevel"], selected: boolean): string {
  const tone = risk === "high"
    ? "bg-red-100/90 text-red-950"
    : risk === "medium"
      ? "bg-amber-100/90 text-amber-950"
      : "bg-emerald-100/80 text-emerald-950";
  return cn(tone, "rounded-sm px-0.5 transition-shadow", selected && "ring-2 ring-foreground/60 ring-offset-1");
}

function styleNoteCopy(match: PlagiarismMatchResult): { title: string; detail: string } {
  const title = presentMatchDetail(match.sourceText).replace(/^【[^】]+】/, "").trim();
  const detail = presentMatchDetail(match.matchedText).trim();
  return {
    title: title || match.matchedFrom,
    detail: detail && detail !== title ? detail : "",
  };
}

const DIM_NAMES: Record<ReviewDimension, string> = {
  academic: "学术规范",
  argument: "论证质量",
  structure: "结构规范",
  integrity: "学术诚信",
};

const DIM_DESCRIPTIONS: Record<ReviewDimension, string> = {
  academic: "口语化、术语一致性、句式规范",
  argument: "论点论据、推理链、因果与过度推断",
  structure: "章节完整性、图表引用、摘要与展望",
  integrity: "引用真实性、数据一致性、统计与归属",
};

/**
 * 阅读桌正文显示美化：保留字符范围，但把裸 LaTeX $\mathrm{Ni}$、Markdown 图片语法和【FIGURE:...】块格式化为整洁文本/标记。
 */
function formatDeskText(raw: string): string {
  return stripDataClaimTags(raw)
    .replace(/\$\s*\\mathrm\{([^}]+)\}\s*\$/g, "$1")
    .replace(/\$([^$\n]{1,64})\$/g, (_, expr: string) =>
      expr
        .replace(/\\mathrm\{([^}]+)\}/g, "$1")
        .replace(/\\text\{([^}]+)\}/g, "$1")
        .replace(/\\_/g, "_")
        .replace(/_([A-Za-z0-9]+)/g, "$1")
        .replace(/\^\{?([0-9+-]+)\}?/g, "$1")
        .replace(/[{}]/g, ""),
    )
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, cap: string) => `\n[图表：${cap.trim() || "插图"}]\n`)
    .replace(/【FIGURE:(\{[\s\S]*?\})】/g, (_, json: string) => {
      try {
        const parsed = JSON.parse(json) as { id?: string; title?: string; caption?: string };
        const label = parsed.title || parsed.caption || parsed.id || "规划图表";
        return `\n[规划配图：${label}]\n`;
      } catch {
        return "\n[规划配图]\n";
      }
    });
}

function reviewPieces(
  text: string,
  partStart: number,
  match: PlagiarismMatchResult | null | undefined,
  reviews: AnchoredReviewIssue[],
): Array<{ text: string; match: PlagiarismMatchResult | null; reviewId?: string }> {
  const bound = match ?? null;
  const ranges = reviews.flatMap((mark) => {
    if (!mark.placed || typeof mark.offset !== "number" || typeof mark.length !== "number") return [];
    const start = Math.max(0, mark.offset - partStart);
    const end = Math.min(text.length, mark.offset + mark.length - partStart);
    if (end <= start) return [];
    return [{ id: mark.id, start, end }];
  }).sort((left, right) => left.start - right.start || right.end - left.end);

  const pieces: Array<{ text: string; match: PlagiarismMatchResult | null; reviewId?: string }> = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor) continue;
    if (range.start > cursor) pieces.push({ text: text.slice(cursor, range.start), match: bound });
    pieces.push({ text: text.slice(range.start, range.end), match: bound, reviewId: range.id });
    cursor = range.end;
  }
  if (cursor < text.length || pieces.length === 0) {
    pieces.push({ text: text.slice(cursor), match: bound });
  }
  return pieces;
}

export interface ReadingDeskProps {
  hasProject: boolean;
  content: string;
  result: PlagiarismCheckResult | null;
  previousOverlap: number | null;
  isCheckOutdated?: boolean;
  checking: boolean;
  stage: PlagiarismStage | null;
  error: string | null;
  webSearch: boolean;
  onWebSearch: (value: boolean) => void;
  projects: Array<{ id: string; title: string }>;
  selectedProjectId: string;
  loadingProject: boolean;
  onLoadProject: (id: string) => void;
  onCheck: () => void;
  onCancel: () => void;
  sections: QualitySection[];
  scope: "full" | string;
  onSaveToProject?: (updated: QualitySection[], changedKeys: string[]) => Promise<void>;
  onApplied: (newContent: string, hint?: { sections?: QualitySection[]; label: string }) => void;
  reviewOpen: boolean;
  onOpenReview: () => void;
  onCloseReview: () => void;
  reviewReport?: FixableReviewReport | null;
  reviewRunning?: boolean;
  reviewProgress?: string;
  reviewRoundStatus?: ReviewRoundStatus | null;
  reviewSelectedDimensions?: ReviewDimension[];
  onToggleReviewDimension?: (dim: ReviewDimension) => void;
  onRunReview?: () => void;
  projectId?: string;
  onFixReviewIssue?: (dimension: ReviewDimension, index: number) => void;
  onDismissReviewIssue?: (dimension: ReviewDimension, index: number) => void;
  onApplyReviewIssue?: (dimension: ReviewDimension, index: number) => void;
}

export function ReadingDesk({
  hasProject,
  content,
  result,
  previousOverlap,
  isCheckOutdated = false,
  checking,
  stage,
  error,
  webSearch,
  onWebSearch,
  projects,
  selectedProjectId,
  loadingProject,
  onLoadProject,
  onCheck,
  onCancel,
  sections,
  scope,
  onSaveToProject,
  onApplied,
  reviewOpen,
  onOpenReview,
  onCloseReview,
  reviewReport = null,
  reviewRunning = false,
  reviewProgress = "",
  reviewRoundStatus = null,
  reviewSelectedDimensions = ["academic", "argument", "structure", "integrity"],
  onToggleReviewDimension,
  onRunReview,
  projectId,
  onFixReviewIssue,
  onDismissReviewIssue,
  onApplyReviewIssue,
}: ReadingDeskProps) {
  const [typeFilter, setTypeFilter] = useState<"all" | PlagiarismMatchType>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Record<string, RewriteSuggestion[]>>({});
  const [ignored, setIgnored] = useState<Record<string, boolean>>({});
  const [rewriting, setRewriting] = useState(false);
  const [saving, setSaving] = useState(false);

  const matches = result?.matches ?? [];
  const styleNotes = useMemo(
    () => matches.filter((match) => match.matchType === "ai"),
    [matches],
  );
  const literalMatches = useMemo(
    () => matches.filter((match) => match.matchType !== "ai" && (typeFilter === "all" || match.matchType === typeFilter)),
    [matches, typeFilter],
  );
  const literalTypeCount = useMemo(
    () => new Set(matches.filter((match) => match.matchType !== "ai").map((match) => match.matchType)).size,
    [matches],
  );
  const placed = useMemo(
    () => placeMatchesInContent(content, literalMatches),
    [content, literalMatches],
  );
  const reviewAnchors = useMemo(
    () => (reviewReport ? anchorReviewReport(content, sections, reviewReport) : []),
    [content, sections, reviewReport],
  );
  const placedReviews = reviewAnchors.filter((item) => item.placed && typeof item.offset === "number");
  const unplacedReviews = reviewAnchors.filter((item) => !item.placed);
  const orderedMatches = useMemo(() => {
    const rank = new Map<string, number>();
    let cursor = 0;
    for (const part of placed.parts) {
      if (part.match && !rank.has(part.match.id)) rank.set(part.match.id, cursor++);
    }
    for (const match of placed.unplaced) {
      if (!rank.has(match.id)) rank.set(match.id, cursor++);
    }
    return [...literalMatches].sort((left, right) => (rank.get(left.id) ?? 0) - (rank.get(right.id) ?? 0));
  }, [literalMatches, placed]);
  const selected = orderedMatches.find((match) => match.id === selectedId) ?? null;
  const selectedIndex = selected ? orderedMatches.findIndex((match) => match.id === selected.id) : -1;
  const selectedReview = reviewAnchors.find((item) => item.id === selectedReviewId) ?? null;
  const overlap = result ? displayedOverlap(result) : null;
  const canRewrite = Boolean(
    selected
    && selected.riskLevel !== "low"
    && selected.matchType !== "ai"
    && !ignored[selected.id],
  );

  useEffect(() => {
    setSelectedId(null);
    setSelectedReviewId(null);
    setSuggestions({});
    setIgnored({});
  }, [result?.checkId]);

  useEffect(() => {
    if (!selectedId) return;
    const node = document.querySelector(`[data-match-id="${CSS.escape(selectedId)}"]`);
    node?.scrollIntoView?.({ block: "center" });
  }, [selectedId]);

  useEffect(() => {
    if (!selectedReviewId) return;
    const node = document.querySelector(`[data-review-id="${CSS.escape(selectedReviewId)}"]`);
    node?.scrollIntoView?.({ block: "center" });
  }, [selectedReviewId]);

  const choose = (id: string, scroll: boolean) => {
    setSelectedId(id);
    setSelectedReviewId(null);
    if (reviewOpen) onCloseReview();
    if (!scroll) return;
    const node = document.querySelector(`[data-match-id="${CSS.escape(id)}"]`);
    node?.scrollIntoView?.({ block: "center" });
  };

  const openReviewIssue = (id: string) => {
    setSelectedReviewId(id);
    setSelectedId(null);
    if (!reviewOpen) onOpenReview();
    const node = document.querySelector(`[data-review-id="${CSS.escape(id)}"]`);
    node?.scrollIntoView?.({ block: "center" });
  };

  const generate = async () => {
    if (!selected || !result) return;
    setRewriting(true);
    try {
      const rows = await rewriteMatch({
        checkId: result.checkId,
        matchId: selected.id,
        originalText: selected.sourceText,
      });
      setSuggestions((prev) => ({ ...prev, [selected.id]: rows }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? getErrorMessage(err) : "生成改写失败");
    } finally {
      setRewriting(false);
    }
  };

  const ignore = async () => {
    if (!selected) return;
    const row = suggestions[selected.id]?.find((item) => item.id);
    try {
      if (row?.id) {
        await updateRewriteSuggestion({ suggestionId: row.id, status: "rejected" });
      }
      setIgnored((prev) => ({ ...prev, [selected.id]: true }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? getErrorMessage(err) : "忽略失败");
    }
  };

  const adopt = async (suggestion: RewriteSuggestion) => {
    if (!selected || !suggestion.suggestedText || suggestion.suggestedText === selected.sourceText) return;
    if (!onSaveToProject || sections.length === 0) {
      toast.error("没有可写回的项目章节");
      return;
    }
    const accepted = { [`${selected.id}-${suggestion.strategy}`]: true };
    const bag = { [selected.id]: [suggestion] };
    const { sections: updated, changedKeys } = applyAcceptedRewritesToSections(
      sections,
      [selected],
      bag,
      accepted,
    );
    if (changedKeys.length === 0) {
      toast.error("没有可写回的章节变更");
      return;
    }
    setSaving(true);
    try {
      await onSaveToProject(updated, changedKeys);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? getErrorMessage(err) : "写回项目失败");
      return;
    } finally {
      setSaving(false);
    }
    if (suggestion.id) {
      try {
        await updateRewriteSuggestion({ suggestionId: suggestion.id, status: "accepted" });
      } catch (err: unknown) {
        toast.error(err instanceof Error ? getErrorMessage(err) : "正文已写回，建议状态未更新");
      }
    }
    const changed = updated.filter((section) => changedKeys.includes(section.key));
    const label = changed.length === 1 ? (changed[0]?.title ?? "本章") : `${changed.length}章`;
    onApplied(buildCheckContentFromSections(updated, scope), { sections: changed, label });
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border/70 bg-white px-4 py-2.5">
        {overlap ? (
          <div className="flex items-baseline gap-2">
            {overlap.legacy && literalMatches.length === 0 ? (
              <>
                <span className="text-xl font-semibold tabular-nums leading-none text-emerald-700">
                  0.0%
                </span>
                <span className="text-xs text-muted-foreground">
                  字面重合 · 没有对上的句子
                </span>
                <span
                  className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[10.5px] text-muted-foreground"
                  title="该历史记录保存于旧版口径（当时将 AI 套写评分记入最高相似度）"
                >
                  旧版 AI 套写评估 {(overlap.value * 100).toFixed(0)} 分
                </span>
              </>
            ) : (
              <>
                <span className={cn(
                  "text-xl font-semibold tabular-nums leading-none",
                  result?.overallRisk === "high"
                    ? "text-red-700"
                    : result?.overallRisk === "medium"
                      ? "text-amber-700"
                      : "text-emerald-700",
                )}>
                  {(overlap.value * 100).toFixed(1)}%
                </span>
                <span className="text-xs text-muted-foreground">
                  字面重合
                  {literalMatches.length === 0 ? " · 没有对上的句子" : ` · ${literalMatches.length} 处`}
                </span>
                {overlap.legacy && (
                  <span className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[10.5px] text-muted-foreground">
                    旧口径
                  </span>
                )}
              </>
            )}
          </div>
        ) : (
          <span className="text-xs font-medium text-muted-foreground">尚未执行查重检测</span>
        )}
        {overlap && (
          <span className="flex items-center gap-2 text-[10.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-red-200" />高</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-amber-200" />中</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-emerald-200" />低</span>
            <span className="inline-flex items-center gap-1"><span className="h-0 w-3 border-b-2 border-foreground/70" />审查定位</span>
          </span>
        )}
        {typeof previousOverlap === "number" && overlap && !overlap.legacy && (
          <span className="text-[11px] text-muted-foreground">上次 {(previousOverlap * 100).toFixed(1)}%</span>
        )}
        {result?.aiStatus === "failed" && (
          <span className="text-[11px] text-amber-700">文风未完成</span>
        )}
        {reviewReport && (
          <button
            type="button"
            onClick={onOpenReview}
            className="rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted/70"
          >
            审查 {reviewReport.overallScore} 分
          </button>
        )}
        <span className="flex-1" />
        <label className="hidden items-center gap-1.5 text-[11px] text-muted-foreground sm:inline-flex">
          <input
            type="checkbox"
            className="rounded border-border"
            checked={webSearch}
            onChange={(event) => onWebSearch(event.target.checked)}
          />
          联网比对
        </label>
        <Button
          type="button"
          variant={reviewOpen ? "secondary" : "outline"}
          size="sm"
          className="h-7 bg-white text-xs sm:hidden"
          onClick={reviewOpen ? onCloseReview : onOpenReview}
        >
          {reviewOpen ? "查重" : "审查"}
        </Button>
        {reviewOpen && onRunReview ? (
          <Button
            type="button"
            size="sm"
            className="h-7 text-xs"
            disabled={reviewRunning}
            onClick={onRunReview}
          >
            {reviewRunning ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
            {reviewReport ? "重新审查" : "开始审查"}
          </Button>
        ) : null}
        {checking ? (
          <Button type="button" variant="outline" size="sm" className="h-7 bg-white text-xs" onClick={onCancel}>
            取消
          </Button>
        ) : (
          <Button
            type="button"
            variant={reviewOpen ? "outline" : "default"}
            size="sm"
            className={cn("h-7 text-xs", reviewOpen && "bg-white")}
            onClick={onCheck}
            disabled={!hasProject || !content.trim()}
          >
            <Search className="mr-1 h-3.5 w-3.5" />
            {result ? "重新查重" : "开始查重"}
          </Button>
        )}
      </div>

      {isCheckOutdated && !checking && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-200/80 bg-amber-50/70 px-4 py-1.5 text-[11.5px] text-amber-900">
          <span>当前展示的是早期版本的检测记录，论文正文已更新。建议点击右上角「重新查重」以对齐最新章节正文。</span>
          <button
            type="button"
            onClick={onCheck}
            className="shrink-0 font-semibold text-amber-950 underline underline-offset-2 hover:opacity-80"
          >
            立即重查
          </button>
        </div>
      )}

      {!hasProject && (
        <div className="border-b border-border/70 bg-muted/20 px-4 py-2">
          <select
            className="w-full bg-transparent text-xs text-foreground outline-none"
            value={selectedProjectId}
            disabled={loadingProject}
            onChange={(event) => onLoadProject(event.target.value)}
          >
            <option value="">选择要检测的项目…</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>{project.title}</option>
            ))}
          </select>
        </div>
      )}

      {(result?.warnings?.length ?? 0) > 0 && (
        <p className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-[11px] text-amber-800">
          {result?.warnings?.join("；")}
        </p>
      )}
      {error && (
        <p className="shrink-0 border-b border-red-200 bg-red-50 px-4 py-1.5 text-[11px] text-red-700">{error}</p>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-muted/15 px-4 py-5 sm:px-6">
          {content.trim() ? (
            <article className="mx-auto max-w-[44rem] rounded-xl border border-border/70 bg-white px-6 py-7 whitespace-pre-wrap text-[14.5px] leading-8 text-foreground shadow-2xs sm:px-8">
              {(() => {
                const nodes: ReactNode[] = [];
                let cursor = 0;
                placed.parts.forEach((part, index) => {
                  const pieces = reviewPieces(part.text, cursor, part.match, placedReviews);
                  pieces.forEach((piece, pieceIndex) => {
                    if (!piece.text) return;
                    const key = `${index}-${pieceIndex}`;
                    const displayText = formatDeskText(piece.text);
                    if (!piece.match && !piece.reviewId) {
                      nodes.push(<span key={key}>{displayText}</span>);
                      return;
                    }
                    const reviewSelected = piece.reviewId != null && piece.reviewId === selectedReviewId;
                    const matchIndex = piece.match ? orderedMatches.findIndex((match) => match.id === piece.match?.id) : -1;
                    nodes.push(
                      <button
                        key={key}
                        type="button"
                        aria-label={piece.text}
                        data-match-id={piece.match?.id}
                        data-review-id={piece.reviewId}
                        className={cn(
                          "text-left",
                          piece.match && highlightClass(piece.match.riskLevel, piece.match.id === selectedId),
                          piece.reviewId && "underline decoration-2 decoration-foreground/70 underline-offset-4",
                          reviewSelected && "rounded-xs bg-muted",
                        )}
                        onClick={() => {
                          if (piece.reviewId && (reviewOpen || !piece.match)) {
                            openReviewIssue(piece.reviewId);
                            return;
                          }
                          if (piece.match) choose(piece.match.id, true);
                        }}
                      >
                        {piece.match && pieceIndex === 0 && matchIndex >= 0 ? (
                          <sup className="mr-0.5 text-[10px] font-semibold tabular-nums">{matchIndex + 1}</sup>
                        ) : null}
                        {displayText}
                      </button>,
                    );
                  });
                  cursor += part.text.length;
                });
                return nodes;
              })()}
            </article>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/70 bg-white py-20 text-center">
              <p className="text-sm font-medium text-foreground/80">
                {hasProject ? "该项目还没有可检测的章节正文" : "请先在上方选择要检测的论文项目"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                系统将按章节加载正文，进行库内字面重合比对与四维学术审查
              </p>
            </div>
          )}
        </div>

        <aside className="flex max-h-[46vh] min-h-0 w-full shrink-0 flex-col overflow-y-auto border-t border-border/70 bg-white lg:max-h-none lg:w-[400px] lg:border-l lg:border-t-0">
          {checking && (
            <div className="p-3.5">
              <QualityCheckProgress checking={checking} stage={stage} />
            </div>
          )}
          {reviewRunning && (
            <div className="border-b border-border/60 bg-muted/25 px-4 py-3 text-xs text-foreground">
              <span className="inline-flex items-center gap-2 font-medium">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                {reviewProgress || "正在执行四维学术审查…"}
              </span>
            </div>
          )}
          {selectedReview ? (
            <div className="space-y-2.5 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {DIM_NAMES[selectedReview.dimension]} · 审查意见
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedReviewId(null)}
                  className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
                >
                  返回列表
                </button>
              </div>
              <ReviewIssueCard
                issue={selectedReview.issue}
                dimension={selectedReview.dimension}
                index={selectedReview.index}
                sections={sections}
                projectId={projectId}
                applyLabel="写入本章"
                onFix={() => onFixReviewIssue?.(selectedReview.dimension, selectedReview.index)}
                onDismiss={() => onDismissReviewIssue?.(selectedReview.dimension, selectedReview.index)}
                onApply={() => onApplyReviewIssue?.(selectedReview.dimension, selectedReview.index)}
              />
            </div>
          ) : selected ? (
            <div className="flex flex-col gap-3 border-b border-border/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-muted-foreground">
                  第 {selectedIndex + 1} 处，共 {orderedMatches.length} 处
                </p>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 bg-white text-xs"
                    disabled={selectedIndex <= 0}
                    onClick={() => {
                      const prev = orderedMatches[selectedIndex - 1];
                      if (prev) choose(prev.id, true);
                    }}
                  >
                    上一处
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 bg-white text-xs"
                    disabled={selectedIndex < 0 || selectedIndex >= orderedMatches.length - 1}
                    onClick={() => {
                      const next = orderedMatches[selectedIndex + 1];
                      if (next) choose(next.id, true);
                    }}
                  >
                    下一处
                  </Button>
                </div>
              </div>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {MATCH_TYPE_LABELS[selected.matchType]}
                  </span>
                  {selected.matchedUrl ? (
                    <a href={selected.matchedUrl} target="_blank" rel="noreferrer" className="mt-1.5 block truncate text-sm font-semibold text-foreground underline">
                      {selected.matchedFrom}
                    </a>
                  ) : (
                    <p className="mt-1.5 truncate text-sm font-semibold text-foreground">{selected.matchedFrom}</p>
                  )}
                </div>
                <p className="shrink-0 text-right">
                  <span className="block text-lg font-semibold tabular-nums leading-none text-foreground">{(selected.similarity * 100).toFixed(0)}%</span>
                  <span className="text-[10px] text-muted-foreground">单段包含率</span>
                </p>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/25 px-3 py-2.5">
                <p className="text-[10px] font-semibold text-muted-foreground">送检句</p>
                <p className="mt-1 text-xs leading-6 text-foreground">{selected.sourceText}</p>
              </div>
              <div className="rounded-lg border border-border/70 bg-white px-3 py-2.5">
                <p className="text-[10px] font-semibold text-muted-foreground">相似片段</p>
                <p className="mt-1 text-xs leading-6 text-foreground/85">{selected.matchedText}</p>
              </div>
              {selected.matchedFrom.startsWith("项目文献") && (
                <p className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                  该来源属于已导入的项目参考文献。若正文中已正确标注引用编号，可按学术规范转述或直接点「忽略」。
                </p>
              )}
              {canRewrite && (
                <div className="flex gap-2">
                  <Button type="button" size="sm" className="h-7 text-xs" disabled={rewriting || saving} onClick={() => void generate()}>
                    {rewriting ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                    生成降重改写
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 bg-white text-xs" disabled={saving} onClick={() => void ignore()}>
                    忽略
                  </Button>
                </div>
              )}
              {ignored[selected.id] && <p className="text-[11px] text-muted-foreground">已忽略</p>}
              {(suggestions[selected.id] ?? []).map((suggestion) => (
                <div key={`${selected.id}-${suggestion.strategy}`} className="rounded-lg border border-border/80 bg-muted/15 p-2.5">
                  <p className="text-[10px] font-semibold text-muted-foreground">{STRATEGY_LABELS[suggestion.strategy] ?? suggestion.strategy}</p>
                  <p className="mt-1 text-xs leading-6 text-foreground">{suggestion.suggestedText}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-2 h-7 bg-white text-xs"
                    disabled={saving}
                    onClick={() => void adopt(suggestion)}
                  >
                    {saving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                    采用并写回
                  </Button>
                </div>
              ))}
            </div>
          ) : reviewOpen ? (
            <div className="flex flex-col gap-3.5 border-b border-border/70 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold text-foreground">四维学术审查</h3>
                    {reviewRoundStatus && (
                      <span className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
                        轮次 {reviewRoundStatus.doneCount}/{reviewRoundStatus.maxRounds}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                    涵盖学术规范、论证质量、结构规范与学术诚信。定位到原句的意见已在正文中加下划线。
                  </p>
                </div>
                {reviewReport && (
                  <div className="shrink-0 rounded-lg border border-border/80 bg-muted/30 px-2.5 py-1 text-right">
                    <span className="block text-base font-bold tabular-nums leading-none text-foreground">
                      {reviewReport.overallScore}
                      <span className="ml-0.5 text-[10px] font-normal text-muted-foreground">分</span>
                    </span>
                    <span className="text-[10px] font-medium text-muted-foreground">
                      等级 {reviewReport.overallGrade}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(["academic", "argument", "structure", "integrity"] as const).map((dim) => {
                  const d = reviewReport?.dimensions[dim];
                  const active = reviewSelectedDimensions.includes(dim);
                  return (
                    <button
                      key={dim}
                      type="button"
                      onClick={() => onToggleReviewDimension?.(dim)}
                      className={cn(
                        "rounded-lg border px-2.5 py-2 text-left transition-all",
                        active
                          ? "border-border/80 bg-white shadow-2xs"
                          : "border-border/50 bg-muted/20 opacity-60 hover:opacity-90",
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-foreground">{DIM_NAMES[dim]}</span>
                        {d ? (
                          <span className="text-xs font-bold tabular-nums text-foreground">
                            {d.incomplete ? "未完成" : `${d.score}分`}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "flex h-4 w-4 items-center justify-center rounded-full border text-[9px]",
                              active
                                ? "border-foreground/70 bg-primary text-primary-foreground"
                                : "border-border bg-white text-transparent",
                            )}
                          >
                            ✓
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[10.5px] leading-snug text-muted-foreground">
                        {d
                          ? d.issueCount > 0
                            ? `${d.issueCount} 项改进建议`
                            : "未发现问题"
                          : DIM_DESCRIPTIONS[dim]}
                      </p>
                    </button>
                  );
                })}
              </div>

              {reviewReport ? (
                reviewReport.summary ? (
                  <p className="rounded-lg border border-border/60 bg-muted/15 p-2.5 text-[11.5px] leading-relaxed text-foreground/85">
                    {reviewReport.summary}
                  </p>
                ) : null
              ) : (
                <div className="rounded-xl border border-dashed border-border/80 bg-muted/15 p-3.5 text-center">
                  <p className="text-xs font-medium text-foreground">尚未生成四维审查报告</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    可勾选上方审查维度，AI 将逐章诊断并给出可写回的修改建议。
                  </p>
                  {onRunReview ? (
                    <Button
                      type="button"
                      size="sm"
                      className="mt-2.5 h-8 w-full text-xs"
                      disabled={reviewRunning || reviewSelectedDimensions.length === 0 || Boolean(reviewRoundStatus?.complete)}
                      onClick={onRunReview}
                    >
                      {reviewRunning ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                      {reviewRoundStatus?.complete
                        ? "已完成 2/2 轮审查"
                        : reviewRoundStatus
                          ? `开始第 ${reviewRoundStatus.doneCount + 1}/${reviewRoundStatus.maxRounds} 轮审查`
                          : "开始四维审查"}
                    </Button>
                  ) : (
                    <p className="mt-2 text-[11px] text-muted-foreground">审查需要绑定项目章节。</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5 border-b border-border/70 p-4 text-xs text-muted-foreground">
              {result && literalMatches.length === 0 ? (
                <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/40 px-3 py-2.5 text-emerald-950">
                  <p className="font-medium">字面重合检测通过（0 处命中）</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-emerald-900/80">
                    文献库、文内和跨项目都没有对上的句子。百分比只统计这些。
                  </p>
                </div>
              ) : (
                <p className="leading-relaxed">
                  点击左侧正文中的高亮色块，或从下方来源列表中选择条目，即可对照「送检句 / 相似片段」并生成降重改写。
                </p>
              )}
            </div>
          )}

          {!reviewOpen && literalTypeCount > 1 && (
            <div className="flex flex-wrap gap-1 border-b border-border/70 px-3.5 py-2">
              {FILTERS.map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-[10.5px] transition-colors",
                    typeFilter === filter.id
                      ? "border-border/80 bg-muted font-semibold text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                  )}
                  onClick={() => setTypeFilter(filter.id)}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          )}

          {!reviewOpen && orderedMatches.length > 0 && !selectedReview && (
            <div className="border-b border-border/70 p-3.5">
              <p className="mb-2 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                相似来源 ({orderedMatches.length})
              </p>
              <ul className="flex flex-col gap-1">
                {orderedMatches.map((match, index) => {
                  const unplaced = placed.unplaced.some((item) => item.id === match.id);
                  return (
                    <li key={match.id}>
                      <button
                        type="button"
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors",
                          match.id === selectedId
                            ? "border-border/80 bg-muted/50 font-medium text-foreground"
                            : "border-transparent hover:bg-muted/30",
                        )}
                        onClick={() => choose(match.id, !unplaced)}
                      >
                        <span className="w-4 shrink-0 tabular-nums text-muted-foreground">{index + 1}</span>
                        <span className={cn(
                          "h-2 w-2 shrink-0 rounded-xs",
                          match.riskLevel === "high" ? "bg-red-400" : match.riskLevel === "medium" ? "bg-amber-400" : "bg-emerald-400",
                        )} />
                        <span className="min-w-0 flex-1 truncate text-foreground">{match.matchedFrom}</span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">{(match.similarity * 100).toFixed(0)}%</span>
                      </button>
                      {unplaced && match.id === selectedId && (
                        <p className="px-2 pb-1 text-[10px] text-muted-foreground">这段没有落在当前正文上</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {placedReviews.length > 0 && reviewOpen && !selectedReview && (
            <div className="border-b border-border/70 p-3.5">
              <p className="mb-2 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                已定位到正文的审查意见 ({placedReviews.length})
              </p>
              <ul className="flex flex-col gap-1.5">
                {placedReviews.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={cn(
                        "w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                        item.id === selectedReviewId
                          ? "border-border/80 bg-muted/50 font-medium text-foreground"
                          : "border-border/60 bg-white hover:bg-muted/25",
                      )}
                      onClick={() => openReviewIssue(item.id)}
                    >
                      <span className="mb-0.5 block text-[10px] font-medium text-muted-foreground">
                        {DIM_NAMES[item.dimension]} · {item.issue.location}
                      </span>
                      <span className="line-clamp-2 text-foreground/90">
                        {item.issue.description}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {unplacedReviews.length > 0 && (
            <div className="border-b border-border/70 p-3.5">
              <p className="mb-2 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                审查未定位 ({unplacedReviews.length})
              </p>
              <ul className="flex flex-col gap-1.5">
                {unplacedReviews.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={cn(
                        "w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                        item.id === selectedReviewId
                          ? "border-border/80 bg-muted/50 font-medium text-foreground"
                          : "border-border/60 bg-white hover:bg-muted/25",
                      )}
                      onClick={() => openReviewIssue(item.id)}
                    >
                      {item.issue.description || item.issue.location || "未定位意见"}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!reviewOpen && styleNotes.length > 0 && (
            <div className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-foreground/85">
                  AI 文风与套话提示 ({styleNotes.length})
                </p>
                <span className="text-[10px] text-muted-foreground">不计入字面重合率</span>
              </div>
              <ul className="mt-2.5 flex flex-col gap-2.5">
                {styleNotes.map((note) => {
                  const copy = styleNoteCopy(note);
                  return (
                    <li key={note.id} className="rounded-xl border border-border/70 bg-muted/15 p-3">
                      <span className="inline-block rounded border border-border/70 bg-white px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {note.matchedFrom}
                      </span>
                      <p className="mt-1.5 text-xs leading-relaxed text-foreground">{copy.title}</p>
                      {copy.detail && (
                        <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">{copy.detail}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

        </aside>
      </div>
    </div>
  );
}
