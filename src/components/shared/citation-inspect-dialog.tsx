"use client";

import { useState, useEffect, useCallback } from "react";
import {
  AlertTriangle,
  BookOpen,
  BookOpenText,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  Quote,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { ProjectData } from "@/contracts/project";
import type {
  ReferenceSourceDetail,
  ReferenceVerifyResult,
} from "@/contracts/references";
import {
  cleanLatexSnippet,
  groupCiteContextsBySection,
  isSnippetOverlapping,
  parseCiteMeta,
} from "@/lib/cite-inspect";
import { findCiteContextsInProject } from "@/components/shared/previews/shared";
import { CiteSnippetText } from "@/components/shared/cite-snippet";
import {
  ReferenceSourceView,
  SourceModePill,
  sourcePrimaryAction,
} from "@/components/shared/reference-source-view";
import { ReferenceFullReader } from "@/components/shared/reference-full-reader";
import { verifyReferenceSupport } from "@/services/references";
import { buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** 会话级 AI 核查结果缓存（同项目同引用同论断再次点开秒出结果） */
const verifyCache = new Map<string, ReferenceVerifyResult>();

export function CitationInspectDialog({
  open,
  onOpenChange,
  project,
  selectedNums,
  clickedContext,
  sourceDetails,
  sourceLoading,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectData;
  selectedNums: number[];
  /** 用户在预览区刚点中的那一句正文（用于对照核查） */
  clickedContext?: string;
  sourceDetails: Record<number, ReferenceSourceDetail>;
  sourceLoading: boolean;
}) {
  const refs = project.references || [];
  const validNums = selectedNums.filter((n) => refs[n - 1]);
  const [activeNum, setActiveNum] = useState<number>(() => validNums[0] ?? selectedNums[0] ?? 1);

  useEffect(() => {
    if (validNums.length > 0 && !validNums.includes(activeNum)) {
      setActiveNum(validNums[0]);
    } else if (validNums.length === 0 && selectedNums.length > 0) {
      setActiveNum(selectedNums[0]);
    }
  }, [selectedNums, validNums, activeNum]);

  const currentNum = validNums.includes(activeNum) ? activeNum : (validNums[0] ?? selectedNums[0]);
  const currentCitation = currentNum ? refs[currentNum - 1] : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[88vh] max-h-[860px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1060px]">
        <DialogHeader className="flex shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-b border-[#1a5632]/10 bg-[#faf9f6] px-6 py-3 pr-12 text-left">
          <div className="flex flex-wrap items-center gap-2.5">
            <DialogTitle className="text-[13px] font-semibold text-[#122820]">
              引用核查与精读
            </DialogTitle>
            {validNums.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="切换引用文献">
                {validNums.map((n) => {
                  const active = n === currentNum;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveNum(n)}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 font-mono text-xs font-medium transition-colors",
                        active
                          ? "bg-[#1a5632] text-white"
                          : "bg-[#1a5632]/8 text-[#1a5632] hover:bg-[#1a5632]/15",
                      )}
                    >
                      [{n}]
                    </button>
                  );
                })}
              </div>
            ) : currentNum ? (
              <span className="rounded-full bg-[#1a5632]/10 px-2 py-0.5 font-mono text-xs font-semibold text-[#1a5632]">
                [{currentNum}]
              </span>
            ) : null}
          </div>
        </DialogHeader>

        {currentNum && currentCitation ? (
          <CitationInspectView
            key={currentNum}
            citeNum={currentNum}
            citation={currentCitation}
            detail={sourceDetails[currentNum] ?? null}
            loading={sourceLoading}
            project={project}
            clickedContext={clickedContext}
          />
        ) : (
          <p className="py-12 text-center text-sm text-[#6b7c72]">
            未在参考文献列表中找到对应条目。
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function VerifySummaryCard({
  projectId,
  citeNum,
  title,
  claim,
  detail,
}: {
  projectId: string;
  citeNum: number;
  title: string;
  claim: string;
  detail: ReferenceSourceDetail | null;
}) {
  const evidenceText =
    detail?.mode === "full" && detail.fullTextChunks?.length
      ? detail.fullTextChunks.map((c) => c.content).join("\n\n")
      : detail?.mode === "abstract" && detail.abstract
        ? detail.abstract
        : "";

  const cacheKey = `${projectId}:${citeNum}:${claim.slice(0, 120)}:${evidenceText.slice(0, 80)}`;
  const [result, setResult] = useState<ReferenceVerifyResult | null>(() =>
    evidenceText ? verifyCache.get(cacheKey) ?? null : null,
  );
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!evidenceText) {
      setResult(null);
      setError(null);
      return;
    }
    setResult(verifyCache.get(cacheKey) ?? null);
    setError(null);
  }, [cacheKey, evidenceText]);

  const runVerify = useCallback(async () => {
    if (!evidenceText || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await verifyReferenceSupport(projectId, {
        refIndex: citeNum,
        claim,
        title,
        evidenceText,
      });
      verifyCache.set(cacheKey, res);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "核查失败，请稍后重试");
    } finally {
      setVerifying(false);
    }
  }, [projectId, citeNum, claim, title, evidenceText, cacheKey, verifying]);

  if (!evidenceText) return null;

  if (!result) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1a5632]/15 bg-gradient-to-r from-[#1a5632]/[0.04] to-[#faf9f6] px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#122820]">
            <Sparkles className="h-3.5 w-3.5 text-[#1a5632]" />
            AI 核查支撑度 & 提炼中文要点
          </p>
          <p className="mt-0.5 text-[11px] text-[#6b7c72]">
            3 秒对比左侧引用句与文献原文，判断是否存在夸大或偏差，并提炼 3 条中文核心结论
          </p>
          {error ? <p className="mt-1 text-[11px] text-red-600">{error}</p> : null}
        </div>
        <button
          type="button"
          onClick={() => void runVerify()}
          disabled={verifying}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#1a5632] px-3 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-[#144327] disabled:opacity-60"
        >
          {verifying ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              核查中…
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              开始核查
            </>
          )}
        </button>
      </div>
    );
  }

  const verdictStyle =
    result.verdict === "supported"
      ? {
          badge: "border-emerald-200 bg-emerald-50 text-emerald-800",
          card: "border-emerald-200/80 bg-emerald-50/40",
          label: "充分支撑",
          Icon: CheckCircle2,
        }
      : result.verdict === "partial"
        ? {
            badge: "border-amber-200 bg-amber-50 text-amber-800",
            card: "border-amber-200/80 bg-amber-50/40",
            label: "部分支撑 · 建议核实",
            Icon: AlertTriangle,
          }
        : {
            badge: "border-red-200 bg-red-50 text-red-700",
            card: "border-red-200/80 bg-red-50/40",
            label: "未见直接依据",
            Icon: XCircle,
          };

  const VerdictIcon = verdictStyle.Icon;

  return (
    <div className={cn("space-y-2.5 rounded-xl border p-4", verdictStyle.card)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
            verdictStyle.badge,
          )}
        >
          <VerdictIcon className="h-3.5 w-3.5" />
          {verdictStyle.label}
        </span>
        <button
          type="button"
          onClick={() => void runVerify()}
          disabled={verifying}
          className="text-[11px] text-[#6b7c72] hover:text-[#1a5632]"
        >
          {verifying ? "重新核查中…" : "重新核查"}
        </button>
      </div>

      <p className="text-[13px] font-medium leading-relaxed text-[#122820]">
        {result.reason}
      </p>

      {result.keyPoints.length > 0 ? (
        <ul className="space-y-1.5 border-t border-[#1a5632]/10 pt-2.5">
          {result.keyPoints.map((pt, idx) => (
            <li key={idx} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-[#2c3f36]">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1a5632]" />
              <span>{pt}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {result.matchedQuote ? (
        <p className="rounded-lg bg-white/80 px-3 py-2 text-[12px] italic leading-relaxed text-[#4f6359]">
          “{result.matchedQuote}”
        </p>
      ) : null}
    </div>
  );
}

function CitationInspectView({
  citeNum,
  citation,
  detail,
  loading,
  project,
  clickedContext,
}: {
  citeNum: number;
  citation: string;
  detail: ReferenceSourceDetail | null;
  loading: boolean;
  project: ProjectData;
  clickedContext?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [showAllHits, setShowAllHits] = useState(false);
  const [showRawBib, setShowRawBib] = useState(false);
  const [rightTab, setRightTab] = useState<"evidence" | "full">("evidence");

  const meta = parseCiteMeta(citation, detail?.title);
  const action = sourcePrimaryAction(detail);
  const cleanedClicked = clickedContext ? cleanLatexSnippet(clickedContext) : "";

  const groups = groupCiteContextsBySection(findCiteContextsInProject(project, citeNum));
  const rawFlatHits = groups.flatMap((g) =>
    g.snippets.map((snippet, idx) => ({
      key: `${g.sectionLabel}-${idx}`,
      sectionLabel: g.sectionLabel,
      snippet: cleanLatexSnippet(snippet),
    })),
  );
  // 去重：过滤掉和顶部「当前点击处」高度重复的摘录
  const otherHits = cleanedClicked
    ? rawFlatHits.filter((h) => !isSnippetOverlapping(h.snippet, cleanedClicked))
    : rawFlatHits;

  const totalHitCount = rawFlatHits.length;
  const visibleHits =
    showAllHits || !cleanedClicked ? otherHits : otherHits.slice(0, 2);
  const hiddenHitCount = otherHits.length - visibleHits.length;

  const canReadFull = detail?.mode === "full" && (detail.fullTextTotalParagraphs ?? 0) > 0;

  useEffect(() => {
    if (!canReadFull && rightTab === "full") {
      setRightTab("evidence");
    }
  }, [canReadFull, rightTab]);

  const handleCopyBib = async () => {
    try {
      await navigator.clipboard.writeText(citation);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* 忽略剪贴板权限异常 */
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* 文献头部信息条（固定不滚） */}
      <header className="flex shrink-0 flex-col gap-3 border-b border-[#1a5632]/10 bg-white px-6 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-[#1a5632]">[{citeNum}]</span>
            {detail ? <SourceModePill mode={detail.mode} /> : null}
            {meta.year ? (
              <span className="rounded bg-[#f3f2ed] px-1.5 py-0.5 text-[11px] font-medium text-[#4f6359]">
                {meta.year}
              </span>
            ) : null}
            {meta.authors ? (
              <span className="truncate text-[12px] text-[#6b7c72]">{meta.authors}</span>
            ) : null}
            {meta.journal ? (
              <span className="truncate text-[12px] font-medium text-[#4f6359]">
                · {meta.journal}
              </span>
            ) : null}
          </div>

          <h3 className="text-[15.5px] font-semibold leading-snug text-[#122820]">
            {meta.title}
          </h3>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {action ? (
            <a
              href={action.href}
              target="_blank"
              rel="noreferrer"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "h-8 border-[#1a5632]/25 text-xs font-medium text-[#1a5632] hover:bg-[#1a5632]/5",
              )}
            >
              {action.href.startsWith("/reader") ? (
                <BookOpen className="h-3.5 w-3.5" />
              ) : (
                <ExternalLink className="h-3.5 w-3.5" />
              )}
              {action.label}
            </a>
          ) : null}
          <button
            type="button"
            onClick={() => void handleCopyBib()}
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "h-8 px-2.5 text-xs text-[#6b7c72] hover:text-[#122820]",
            )}
            title="复制完整 GB/T 7714 书目"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#1a5632]" />
                已复制
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                复制书目
              </>
            )}
          </button>
        </div>
      </header>

      {/* 主体双栏独立滚动区 */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* 左栏：我的正文引用 */}
        <aside className="shrink-0 space-y-4 overflow-y-auto border-b border-[#1a5632]/10 bg-[#faf9f6]/60 px-5 py-4 md:w-[330px] md:border-b-0 md:border-r">
          {cleanedClicked ? (
            <div className="rounded-xl border border-[#1a5632]/25 bg-white p-3.5 shadow-2xs">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#1a5632]">
                <MapPin className="h-3.5 w-3.5" />
                当前点击处（核对这句）
              </div>
              <p className="leading-relaxed">
                <CiteSnippetText snippet={cleanedClicked} citeNum={citeNum} className="text-[13px] text-[#122820]" />
              </p>
            </div>
          ) : null}

          <div>
            <h4 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#6b7c72]">
              <Quote className="h-3 w-3" />
              {cleanedClicked
                ? otherHits.length > 0
                  ? `文中另有 ${otherHits.length} 处引用`
                  : `全文共引用 ${totalHitCount} 处`
                : totalHitCount > 0
                  ? `全文共引用 ${totalHitCount} 处`
                  : "正文引用位置"}
            </h4>

            {visibleHits.length > 0 ? (
              <div className="space-y-2.5">
                {visibleHits.map((hit) => (
                  <div
                    key={hit.key}
                    className="rounded-lg border border-[#1a5632]/8 bg-white px-3 py-2.5"
                  >
                    <span className="mb-1 inline-block text-[10px] font-semibold text-[#1a5632]">
                      {hit.sectionLabel}
                    </span>
                    <p>
                      <CiteSnippetText snippet={hit.snippet} citeNum={citeNum} className="text-[12.5px]" />
                    </p>
                  </div>
                ))}

                {hiddenHitCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllHits(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1a5632] hover:underline"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                    展开其余 {hiddenHitCount} 处引用
                  </button>
                ) : cleanedClicked && otherHits.length > 2 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllHits(false)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6b7c72] hover:text-[#122820]"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                    收起其他引用
                  </button>
                ) : null}
              </div>
            ) : !cleanedClicked ? (
              <p className="text-[12px] text-[#9aa8a0]">正文里还没有标 [{citeNum}]。</p>
            ) : null}
          </div>

          {/* 折叠式完整书目 */}
          <div className="border-t border-[#1a5632]/10 pt-3">
            <button
              type="button"
              onClick={() => setShowRawBib((prev) => !prev)}
              className="flex w-full items-center justify-between text-[11px] font-medium text-[#6b7c72] hover:text-[#122820]"
            >
              <span className="flex items-center gap-1.5">
                <FileText className="h-3 w-3" />
                原始书目 / 文件名
              </span>
              {showRawBib ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            {showRawBib ? (
              <p className="mt-2 break-all rounded-lg bg-white p-2.5 text-[11.5px] leading-relaxed text-[#4f6359] select-all">
                {citation}
              </p>
            ) : null}
          </div>
        </aside>

        {/* 右栏：AI 核查 + 原文证据 / 完整全文精读 */}
        <section className="flex min-h-0 flex-1 flex-col bg-white">
          {/* 右栏顶部 Tab 切换 */}
          <div className="flex shrink-0 items-center justify-between border-b border-[#1a5632]/10 px-6 py-2.5">
            <div className="inline-flex items-center rounded-lg bg-[#f3f2ed] p-0.5" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === "evidence"}
                onClick={() => setRightTab("evidence")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  rightTab === "evidence"
                    ? "bg-white text-[#122820] shadow-2xs"
                    : "text-[#6b7c72] hover:text-[#122820]",
                )}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#1a5632]" />
                核查与核心依据
              </button>
              {canReadFull ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "full"}
                  onClick={() => setRightTab("full")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors",
                    rightTab === "full"
                      ? "bg-white text-[#122820] shadow-2xs"
                      : "text-[#6b7c72] hover:text-[#122820]",
                  )}
                >
                  <BookOpenText className="h-3.5 w-3.5 text-[#1a5632]" />
                  完整全文
                  <span className="rounded bg-[#1a5632]/10 px-1.5 py-0.2 text-[10px] text-[#1a5632]">
                    {detail?.fullTextTotalParagraphs} 段
                  </span>
                </button>
              ) : null}
            </div>
          </div>

          {/* 右栏滚动主体 */}
          <div className="flex-1 overflow-y-auto px-6 py-4">
            {rightTab === "full" && canReadFull ? (
              <ReferenceFullReader
                projectId={project.id}
                citeNum={citeNum}
                initialParagraphs={detail?.fullTextParagraphs}
              />
            ) : (
              <div className="space-y-4">
                {!loading && detail ? (
                  <VerifySummaryCard
                    projectId={project.id}
                    citeNum={citeNum}
                    title={meta.title}
                    claim={cleanedClicked}
                    detail={detail}
                  />
                ) : null}

                <ReferenceSourceView
                  detail={detail}
                  loading={loading}
                  hideActions
                  layout="reader"
                  query={cleanedClicked || undefined}
                />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
