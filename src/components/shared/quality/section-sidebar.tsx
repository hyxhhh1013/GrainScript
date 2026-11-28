"use client";

import { cn } from "@/lib/utils";
import type { QualitySection } from "@/lib/quality-sections";

interface SectionSidebarProps {
  sections: QualitySection[];
  activeScope: "full" | string;
  onSelectScope: (scope: "full" | string) => void;
  hitCounts?: Record<string, { count: number; worst: "high" | "medium" | "low" | null }> | null;
  className?: string;
}

function hitDot(worst: "high" | "medium" | "low" | null): string {
  if (worst === "high") return "bg-red-500";
  if (worst === "medium") return "bg-amber-500";
  if (worst === "low") return "bg-emerald-600";
  return "bg-muted-foreground/30";
}

export function SectionSidebar({
  sections,
  activeScope,
  onSelectScope,
  hitCounts = null,
  className,
}: SectionSidebarProps) {
  if (sections.length === 0) return null;

  const total = sections.reduce((n, s) => n + s.wordCount, 0);
  const totalHits = hitCounts
    ? Object.values(hitCounts).reduce((n, row) => n + row.count, 0)
    : null;

  return (
    <aside className={cn("flex w-56 shrink-0 flex-col border-r border-border/70 bg-muted/25 xl:w-64", className)}>
      <div className="border-b border-border/70 bg-white px-3.5 py-3">
        <p className="text-xs font-semibold text-foreground">论文章节</p>
        <p className="mt-0.5 text-[10.5px] text-muted-foreground">
          共 {total.toLocaleString()} 字 · {sections.length} 章
        </p>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
        <button
          type="button"
          onClick={() => onSelectScope("full")}
          className={cn(
            "w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-all",
            activeScope === "full"
              ? "border-border/80 bg-white font-semibold text-foreground shadow-2xs"
              : "border-transparent text-foreground/80 hover:bg-white/70 hover:text-foreground",
          )}
        >
          <span className="block">全文检测</span>
          <span className="mt-0.5 block text-[10.5px] font-normal text-muted-foreground">
            {totalHits == null ? "所有章节合并" : `${totalHits} 处字面重合`}
          </span>
        </button>
        {sections.map((s) => {
          const active = activeScope === s.key;
          const hit = hitCounts?.[s.key];
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => onSelectScope(s.key)}
              className={cn(
                "w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-all",
                active
                  ? "border-border/80 bg-white font-semibold text-foreground shadow-2xs"
                  : "border-transparent text-foreground/80 hover:bg-white/70 hover:text-foreground",
              )}
            >
              <span className="block truncate">{s.title}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-normal tabular-nums text-muted-foreground">
                {hit && (
                  <span className={cn("h-1.5 w-1.5 rounded-full", hitDot(hit.worst))} />
                )}
                {s.wordCount.toLocaleString()} 字
                {hit ? ` · ${hit.count} 处` : ""}
              </span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
