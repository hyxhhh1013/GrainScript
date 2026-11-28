"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpenText, Loader2, Search, X } from "lucide-react";
import { fetchReferenceSources } from "@/services/references";
import type { ReferenceSourceDetail } from "@/contracts/references";
import { cn } from "@/lib/utils";

type FullParagraph = NonNullable<ReferenceSourceDetail["fullTextParagraphs"]>[number];

/** 会话级全文缓存，切换 Tab 或再次打开秒渲染 */
const fullTextCache = new Map<string, FullParagraph[]>();

function highlightQueryInText(text: string, keyword: string) {
  const q = keyword.trim();
  if (!q || q.length < 2) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="rounded bg-amber-200/80 px-0.5 text-[#122820]">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export function ReferenceFullReader({
  projectId,
  citeNum,
  initialParagraphs,
}: {
  projectId: string;
  citeNum: number;
  initialParagraphs?: FullParagraph[] | null;
}) {
  const cacheKey = `${projectId}:${citeNum}`;
  const [paragraphs, setParagraphs] = useState<FullParagraph[]>(
    () => initialParagraphs ?? fullTextCache.get(cacheKey) ?? [],
  );
  const [loading, setLoading] = useState<boolean>(
    () => !(initialParagraphs && initialParagraphs.length > 0) && !fullTextCache.has(cacheKey),
  );
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const paraRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  useEffect(() => {
    if (initialParagraphs && initialParagraphs.length > 0) {
      fullTextCache.set(cacheKey, initialParagraphs);
      setParagraphs(initialParagraphs);
      setLoading(false);
      return;
    }
    const cached = fullTextCache.get(cacheKey);
    if (cached) {
      setParagraphs(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchReferenceSources(projectId, [citeNum], undefined, { full: true })
      .then((items) => {
        if (cancelled) return;
        const list = items[0]?.fullTextParagraphs ?? [];
        fullTextCache.set(cacheKey, list);
        setParagraphs(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "加载完整全文失败");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, projectId, citeNum, initialParagraphs]);

  const sections = useMemo(
    () => paragraphs.filter((p) => p.heading).slice(0, 14),
    [paragraphs],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return paragraphs;
    return paragraphs.filter((p) => p.content.toLowerCase().includes(q));
  }, [paragraphs, search]);

  const jumpToParagraph = (id: number) => {
    const el = paraRefs.current.get(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#6b7c72]">
        <Loader2 className="h-4 w-4 animate-spin text-[#1a5632]" />
        正在加载完整正文…
      </div>
    );
  }

  if (error) {
    return <p className="py-6 text-center text-xs text-red-600">{error}</p>;
  }

  if (paragraphs.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-[#9aa8a0]">
        暂无可展示的完整正文段落。
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {/* 搜索栏 + 章节快速跳转 */}
      <div className="sticky top-0 z-10 space-y-2.5 border-b border-[#1a5632]/10 bg-white/95 pb-3 pt-0.5 backdrop-blur-sm">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#9aa8a0]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="在全文中检索关键词（如催化剂、产量、温度、ZnCl2…）"
            className="h-8 w-full rounded-lg border border-[#1a5632]/15 bg-[#faf9f6] pl-8 pr-16 text-xs text-[#122820] placeholder:text-[#9aa8a0] focus:border-[#1a5632]/40 focus:bg-white focus:outline-none"
          />
          {search ? (
            <div className="absolute right-2 flex items-center gap-1.5">
              <span className="text-[10px] text-[#6b7c72]">{filtered.length} 段</span>
              <button
                type="button"
                onClick={() => setSearch("")}
                className="rounded p-0.5 text-[#9aa8a0] hover:bg-[#1a5632]/10 hover:text-[#122820]"
                aria-label="清空搜索"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <span className="pointer-events-none absolute right-3 text-[10px] text-[#9aa8a0]">
              共 {paragraphs.length} 段
            </span>
          )}
        </div>

        {sections.length > 0 && !search ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#9aa8a0]">
              <BookOpenText className="h-3 w-3" />
              章节
            </span>
            {sections.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => jumpToParagraph(sec.id)}
                className="rounded-md bg-[#f3f2ed] px-2 py-0.5 text-[11px] text-[#3d4f46] transition-colors hover:bg-[#1a5632]/10 hover:text-[#1a5632]"
              >
                {sec.heading}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* 正文阅读流 */}
      {filtered.length === 0 ? (
        <p className="py-8 text-center text-xs text-[#9aa8a0]">
          未在全文中找到包含「{search}」的段落。
        </p>
      ) : (
        <article className="space-y-3.5 pb-4">
          {filtered.map((para) => (
            <div
              key={para.id}
              ref={(el) => {
                if (el) paraRefs.current.set(para.id, el);
                else paraRefs.current.delete(para.id);
              }}
              className={cn(
                "scroll-mt-24 rounded-lg px-1 py-0.5",
                para.heading && "border-t border-[#1a5632]/10 pt-3 first:border-t-0 first:pt-0",
              )}
            >
              {para.heading ? (
                <h5 className="mb-1.5 text-[13px] font-semibold text-[#1a5632]">
                  {para.heading}
                </h5>
              ) : null}
              <p className="text-[13.5px] leading-[1.8] text-[#1c3027]">
                {highlightQueryInText(para.content, search)}
              </p>
            </div>
          ))}
        </article>
      )}
    </div>
  );
}
