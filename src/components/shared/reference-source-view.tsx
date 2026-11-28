"use client";

import { useState, useCallback, useEffect, type ReactNode } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Languages,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import type { ReferenceSourceDetail } from "@/contracts/references";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  highlightEvidenceSentences,
  isMostlyEnglish,
  splitAbstractSentences,
  shortCiteTitle,
} from "@/lib/cite-inspect";
import { streamTranslate } from "@/services/translate";

/**
 * 引用「原文三态」：
 *   - full     知识库 PDF 原文片段 + 「阅读全文」
 *   - abstract 外部导入摘要（无 PDF，仅供概括引用）
 *   - bib_only 仅书目
 */

/** 会话级译文缓存（同一篇文献再次点开秒出中文，不重复消耗 token） */
const translationCache = new Map<string, string>();

function SourceAction({
  href,
  children,
}: {
  href: string;
  external?: boolean;
  children: ReactNode;
}) {
  const className = cn(buttonVariants({ variant: "outline", size: "sm" }), "h-7 text-xs");
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  );
}

export function sourceModeLabel(mode: ReferenceSourceDetail["mode"]): string {
  if (mode === "full") return "知识库全文";
  if (mode === "abstract") return "仅摘要";
  return "仅书目";
}

export function SourceModePill({
  mode,
}: {
  mode: ReferenceSourceDetail["mode"];
}) {
  const label = sourceModeLabel(mode);
  const tone =
    mode === "full"
      ? "border-[#1a5632]/20 bg-[#1a5632]/8 text-[#1a5632]"
      : mode === "abstract"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-[#1a5632]/10 bg-[#f6f5f1] text-[#6b7c72]";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-wide",
        tone,
      )}
    >
      {label}
    </span>
  );
}

/** 结构化渲染一段摘要（关键结果/结论句以浅实验室绿左边框突出） */
function StructuredAbstract({
  text,
  readerMode,
}: {
  text: string;
  readerMode: boolean;
}) {
  const sentences = splitAbstractSentences(text);
  if (sentences.length === 0) return null;

  const hasFinding = sentences.some((s) => s.role === "finding");

  return (
    <div className={cn("space-y-2.5", readerMode ? "text-[13.5px] leading-[1.75]" : "text-[13px] leading-relaxed")}>
      {sentences.map((s, idx) =>
        s.role === "finding" ? (
          <p
            key={idx}
            className="rounded-r-lg border-l-[3px] border-[#1a5632] bg-[#1a5632]/[0.05] px-3 py-2 text-[#10261d]"
          >
            {s.text}
          </p>
        ) : (
          <p key={idx} className="px-1 text-[#2c3f36]">
            {s.text}
          </p>
        ),
      )}
      {readerMode && hasFinding ? (
        <p className="flex items-center gap-1.5 pt-1 text-[11px] text-[#6b7c72]">
          <span className="inline-block h-2.5 w-[3px] rounded-full bg-[#1a5632]" />
          已自动标出含定量结果或核心结论的句子
        </p>
      ) : null}
    </div>
  );
}

/** 单条原文证据卡：优先高亮最匹配的 1-2 句核心证据，同段其余上下文可一键展开 */
function EvidenceChunkCard({
  index,
  content,
  relevant,
  query,
  readerMode,
}: {
  index: number;
  content: string;
  relevant?: boolean;
  query?: string;
  readerMode: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const sentences = highlightEvidenceSentences(content, query);
  const matchedSentences = sentences.filter((s) => s.matched);
  const hasExtraContext = sentences.length > matchedSentences.length;

  if (!readerMode) {
    return (
      <div className="rounded-lg border border-[#1a5632]/10 bg-[#faf9f6] p-3">
        <p className="text-[12.5px] leading-relaxed text-[#122820]">{content}</p>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "rounded-xl border transition-colors",
        relevant
          ? "border-[#1a5632]/20 bg-white"
          : "border-[#1a5632]/10 bg-[#faf9f6]",
      )}
    >
      <div className="flex items-center justify-between border-b border-[#1a5632]/8 px-3.5 py-2">
        <span className="text-[11px] font-medium text-[#4f6359]">
          原文证据 {index + 1}
        </span>
        {relevant ? (
          <span className="rounded-full bg-[#1a5632]/10 px-2 py-0.5 text-[10px] font-medium text-[#1a5632]">
            命中引用句
          </span>
        ) : null}
      </div>

      <div className="space-y-2.5 px-3.5 py-3">
        {expanded ? (
          <div className="space-y-2 text-[13.5px] leading-[1.75]">
            {sentences.map((s, si) => (
              <p
                key={si}
                className={cn(
                  s.matched
                    ? "rounded-r-md border-l-[3px] border-[#1a5632] bg-[#1a5632]/[0.06] px-2.5 py-1.5 font-medium text-[#10261d]"
                    : "text-[#4f6359]",
                )}
              >
                {s.text}
              </p>
            ))}
          </div>
        ) : (
          <div className="space-y-2 text-[13.5px] leading-[1.75]">
            {matchedSentences.map((s, si) => (
              <p
                key={si}
                className="rounded-r-md border-l-[3px] border-[#1a5632] bg-[#1a5632]/[0.06] px-3 py-2 text-[#10261d]"
              >
                {s.text}
              </p>
            ))}
          </div>
        )}

        {hasExtraContext ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6b7c72] hover:text-[#1a5632]"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                只看核心句
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                展开前后上下文（共 {sentences.length} 句）
              </>
            )}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function useSourceTranslation(sourceText: string | null) {
  const cacheKey = sourceText ? sourceText.slice(0, 2400) : "";
  const [translated, setTranslated] = useState<string>(() =>
    cacheKey ? translationCache.get(cacheKey) ?? "" : "",
  );
  const [showZh, setShowZh] = useState<boolean>(() => Boolean(cacheKey && translationCache.has(cacheKey)));
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);

  useEffect(() => {
    if (!cacheKey) {
      setTranslated("");
      setShowZh(false);
      setTranslating(false);
      setTranslateError(null);
      return;
    }
    const cached = translationCache.get(cacheKey);
    if (cached) {
      setTranslated(cached);
      setShowZh(true);
    } else {
      setTranslated("");
      setShowZh(false);
    }
    setTranslating(false);
    setTranslateError(null);
  }, [cacheKey]);

  const toggleTranslate = useCallback(async () => {
    if (!cacheKey || translating) return;
    if (translated) {
      setShowZh((prev) => !prev);
      return;
    }
    setTranslating(true);
    setTranslateError(null);
    setShowZh(true);
    try {
      const full = await streamTranslate(
        { text: cacheKey, targetLang: "zh" },
        (partial) => {
          setTranslated(partial);
        },
      );
      if (full.trim()) {
        translationCache.set(cacheKey, full.trim());
        setTranslated(full.trim());
      }
    } catch (err) {
      setTranslateError(err instanceof Error ? err.message : "翻译失败，请稍后重试");
      setShowZh(false);
    } finally {
      setTranslating(false);
    }
  }, [cacheKey, translated, translating]);

  return { translated, showZh, translating, translateError, toggleTranslate };
}

export function ReferenceSourceView({
  detail,
  loading,
  hideActions = false,
  layout = "popover",
  query,
}: {
  detail: ReferenceSourceDetail | null;
  loading: boolean;
  /** 弹窗标题区已放主按钮时，正文不再重复 */
  hideActions?: boolean;
  /** popover: 侧栏小气泡紧凑模式；reader: 预览核查弹窗无内滚动直读模式 */
  layout?: "popover" | "reader";
  /** 当前点击的引用句（用于句级精准高亮） */
  query?: string;
}) {
  const readerMode = layout === "reader";

  const translatableText =
    detail?.mode === "abstract" && detail.abstract
      ? detail.abstract
      : detail?.mode === "full" && detail.fullTextChunks?.length
        ? detail.fullTextChunks.map((c) => c.content).join("\n\n")
        : null;

  const canTranslate = Boolean(translatableText && isMostlyEnglish(translatableText));
  const { translated, showZh, translating, translateError, toggleTranslate } =
    useSourceTranslation(canTranslate ? translatableText : null);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-6 text-xs text-[#6b7c72]">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1a5632]" />
        正在核对文献原文…
      </div>
    );
  }

  if (!detail) {
    return <p className="py-2 text-xs text-[#9aa8a0]">未找到该引用的原文信息</p>;
  }

  if (detail.mode === "full" && detail.fullTextChunks && detail.fullTextChunks.length > 0) {
    const hasRelevantHit = detail.fullTextChunks.some((c) => c.relevant);
    const zhChunks = showZh && translated
      ? translated.split(/\n\n+/).map((p) => p.trim()).filter(Boolean)
      : null;

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[11px] text-[#6b7c72]">
            {hasRelevantHit ? (
              <>
                <Sparkles className="h-3 w-3 text-[#1a5632]" />
                已精准拎出对应当前引用句的核心原文（点击可展开整段）
              </>
            ) : (
              <>知识库 PDF 原文摘录（共 {detail.fullTextChunks.length} 段）</>
            )}
          </p>
          {canTranslate ? (
            <button
              type="button"
              onClick={() => void toggleTranslate()}
              disabled={translating}
              className="inline-flex items-center gap-1 rounded-md border border-[#1a5632]/20 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1a5632] transition-colors hover:bg-[#1a5632]/5 disabled:opacity-60"
            >
              {translating ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Languages className="h-3 w-3" />
              )}
              {translating ? "正在翻译…" : showZh ? "查看英文原文" : "译成中文"}
            </button>
          ) : null}
        </div>

        {translateError ? (
          <p className="text-[11px] text-red-600">{translateError}</p>
        ) : null}

        <div className={cn("space-y-3", !readerMode && "max-h-60 overflow-y-auto pr-1")}>
          {zhChunks ? (
            zhChunks.map((chunk, ci) => (
              <div
                key={ci}
                className="rounded-xl border border-[#1a5632]/15 bg-[#faf9f6] p-3.5"
              >
                <span className="mb-1 inline-block text-[10px] font-medium text-[#1a5632]">
                  中文译文 · 证据 {ci + 1}
                </span>
                <p className={cn("text-[#122820]", readerMode ? "text-[13.5px] leading-[1.75]" : "text-[13px] leading-relaxed")}>
                  {chunk}
                </p>
              </div>
            ))
          ) : (
            detail.fullTextChunks.map((chunk, ci) => (
              <EvidenceChunkCard
                key={ci}
                index={ci}
                content={chunk.content}
                relevant={chunk.relevant}
                query={query}
                readerMode={readerMode}
              />
            ))
          )}
        </div>

        {!hideActions && detail.sourceName ? (
          <SourceAction href={`/reader?file=${encodeURIComponent(detail.sourceName)}`}>
            <BookOpen className="h-3.5 w-3.5" />
            新窗口阅读全文
          </SourceAction>
        ) : null}
      </div>
    );
  }

  if (detail.mode === "abstract" && detail.abstract) {
    const pdfName = detail.sourceName?.toLowerCase().endsWith(".pdf") ? detail.sourceName : null;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[#6b7c72]">
            {pdfName
              ? "知识库已有这篇 PDF，全文索引未就绪；下方为摘要，可点右上角直接开阅读器。"
              : "当前仅有摘要（无本地 PDF 全文），核对具体实验数值建议打开原文。"}
          </p>
          {canTranslate ? (
            <button
              type="button"
              onClick={() => void toggleTranslate()}
              disabled={translating}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#1a5632]/25 bg-[#1a5632]/[0.06] px-2.5 py-1 text-[11px] font-medium text-[#1a5632] transition-colors hover:bg-[#1a5632]/12 disabled:opacity-60"
            >
              {translating ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Languages className="h-3 w-3" />
              )}
              {translating ? "正在翻译…" : showZh ? "查看英文原文" : "译成中文"}
            </button>
          ) : null}
        </div>

        {translateError ? (
          <p className="text-[11px] text-red-600">{translateError}</p>
        ) : null}

        <div
          className={cn(
            "rounded-xl border border-[#1a5632]/10 bg-[#faf9f6] p-4",
            !readerMode && "max-h-56 overflow-y-auto",
          )}
        >
          {showZh && translated ? (
            <StructuredAbstract text={translated} readerMode={readerMode} />
          ) : (
            <StructuredAbstract text={detail.abstract} readerMode={readerMode} />
          )}
        </div>

        {!hideActions && pdfName ? (
          <SourceAction href={`/reader?file=${encodeURIComponent(pdfName)}`}>
            <BookOpen className="h-3.5 w-3.5" />
            新窗口阅读全文
          </SourceAction>
        ) : null}
        {!hideActions && detail.openAccessUrl ? (
          <SourceAction href={detail.openAccessUrl} external>
            <ExternalLink className="h-3.5 w-3.5" />
            开放获取原文
          </SourceAction>
        ) : null}
      </div>
    );
  }

  const searchTitle = shortCiteTitle(detail.citation, detail.title);
  const scholarUrl = `https://scholar.google.com/scholar?q=${encodeURIComponent(searchTitle)}`;
  const hasLocalPdf = Boolean(detail.sourceName?.toLowerCase().endsWith(".pdf"));

  return (
    <div className="space-y-3 rounded-xl border border-dashed border-[#1a5632]/20 bg-[#faf9f6] p-4">
      <p className="text-[13px] leading-relaxed text-[#4f6359]">
        {hasLocalPdf
          ? "知识库中已匹配到对应 PDF 文件，但全文索引尚未就绪。可直接打开 PDF 阅读器核对原文，或在知识库中执行一次更新索引。"
          : "该文献目前仅录入书目信息，暂无本地 PDF 或摘要。核对观点与数据时请通过下方链接查看原文，或将 PDF 上传至知识库后重新索引。"}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {!hideActions && hasLocalPdf && detail.sourceName ? (
          <SourceAction href={`/reader?file=${encodeURIComponent(detail.sourceName)}`}>
            <BookOpen className="h-3.5 w-3.5" />
            新窗口阅读全文
          </SourceAction>
        ) : null}
        {!hideActions && detail.doi ? (
          <SourceAction href={`https://doi.org/${detail.doi}`} external>
            <FileText className="h-3.5 w-3.5" />
            DOI {detail.doi}
          </SourceAction>
        ) : null}
        <SourceAction href={scholarUrl} external>
          <Search className="h-3.5 w-3.5" />
          Google 学术检索原文
        </SourceAction>
      </div>
    </div>
  );
}

export function sourcePrimaryAction(detail: ReferenceSourceDetail | null): {
  href: string;
  external: boolean;
  label: string;
} | null {
  if (!detail) return null;
  if (detail.sourceName?.toLowerCase().endsWith(".pdf")) {
    return {
      href: `/reader?file=${encodeURIComponent(detail.sourceName)}`,
      external: true,
      label: "新窗口阅读全文",
    };
  }
  if (detail.openAccessUrl) {
    return { href: detail.openAccessUrl, external: true, label: "开放获取原文" };
  }
  if (detail.doi) {
    return { href: `https://doi.org/${detail.doi}`, external: true, label: "通过 DOI 打开" };
  }
  return null;
}
