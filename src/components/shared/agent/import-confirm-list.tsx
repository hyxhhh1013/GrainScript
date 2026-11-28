"use client";

import { useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  IMPORT_SOURCE_LABELS,
  TOPIC_FIT_LABEL,
  literatureLandingUrl,
  type ImportConfirmItem,
} from "@/lib/agent/hitl/import-confirm-view";
import { cn } from "@/lib/utils";

export function ImportConfirmList({
  items,
  selected,
  onToggle,
  onSetAll,
  className,
  listClassName,
}: {
  items: ImportConfirmItem[];
  selected: Set<number> | null;
  onToggle: (idx: number, checked: boolean) => void;
  onSetAll: (checked: boolean) => void;
  className?: string;
  listClassName?: string;
}) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const selectedCount = selected?.size ?? 0;

  return (
    <div className={cn("mt-2", className)}>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[11px] text-muted-foreground">
          已收集 {items.length} 篇，已选 {selectedCount} 篇 · 理由和摘要前几行已展开
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            className="text-[11px] font-medium text-foreground hover:underline"
            onClick={() => onSetAll(true)}
          >
            全选
          </button>
          <button
            type="button"
            className="text-[11px] text-muted-foreground hover:text-foreground hover:underline"
            onClick={() => onSetAll(false)}
          >
            全不选
          </button>
        </div>
      </div>
      <div className={cn("max-h-[min(48vh,22rem)] overflow-y-auto rounded-lg border border-border/70 bg-white", listClassName)}>
        {items.map((item, i) => {
          const checked = selected?.has(i) ?? false;
          const open = openIdx === i;
          return (
            <ImportConfirmRow
              key={`${item.id}:${i}`}
              item={item}
              checked={checked}
              open={open}
              onToggleChecked={(v) => onToggle(i, v)}
              onToggleOpen={() => setOpenIdx(open ? null : i)}
            />
          );
        })}
      </div>
    </div>
  );
}

function ImportConfirmRow({
  item,
  checked,
  open,
  onToggleChecked,
  onToggleOpen,
}: {
  item: ImportConfirmItem;
  checked: boolean;
  open: boolean;
  onToggleChecked: (checked: boolean) => void;
  onToggleOpen: () => void;
}) {
  const authors =
    item.authors.length > 0
      ? `${item.authors.slice(0, 4).join(", ")}${item.authors.length > 4 ? " 等" : ""}`
      : "";
  const landing = literatureLandingUrl(item);
  const doiHref = item.doi
    ? `https://doi.org/${item.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")}`
    : null;

  return (
    <div className="border-b border-border/50 last:border-0">
      <div className="flex items-start gap-2.5 px-3 py-2">
        <Checkbox
          checked={checked}
          onCheckedChange={(v) => onToggleChecked(v === true)}
          className="mt-0.5"
          aria-label={`选择 ${item.title || "文献"}`}
        />
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={onToggleOpen}
          aria-expanded={open}
        >
          <p className="text-[12px] font-medium leading-snug break-words text-foreground">
            {item.title || "(无标题)"}
          </p>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
            {[item.year, item.journal, item.doi].filter(Boolean).join(" · ")}
          </p>
          {(item.citedByCount != null || item.source || item.isOpenAccess || item.topicFit) && (
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {item.topicFit ? (
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[9px] leading-none font-medium",
                    item.topicFit === "aligned"
                      ? "bg-emerald-600/12 text-emerald-800"
                      : "bg-amber-500/12 text-amber-800",
                  )}
                >
                  {TOPIC_FIT_LABEL[item.topicFit]}
                </span>
              ) : null}
              {item.citedByCount != null && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[9px] leading-none text-muted-foreground">
                  被引 {item.citedByCount}
                </span>
              )}
              {item.source && IMPORT_SOURCE_LABELS[item.source] && (
                <span className="rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[9px] leading-none text-foreground/80">
                  {IMPORT_SOURCE_LABELS[item.source]}
                </span>
              )}
              {item.isOpenAccess && (
                <span className="rounded bg-emerald-600/10 px-1.5 py-0.5 text-[9px] leading-none text-emerald-700">
                  OA
                </span>
              )}
            </div>
          )}
          {item.why ? (
            <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-foreground/85">
              {item.why}
            </p>
          ) : null}
          {!open && item.abstract?.trim() ? (
            <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-muted-foreground">
              {item.abstractExcerpt ? "开放获取首段：" : ""}
              {item.abstract.trim()}
            </p>
          ) : null}
          {!open && !item.abstract?.trim() ? (
            <p className="mt-1 text-[10.5px] text-muted-foreground">检索未带摘要，点开可看链接。</p>
          ) : null}
          <span className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-medium text-foreground/80">
            {open ? "收起" : "作者与链接"}
            <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
          </span>
        </button>
      </div>
      {open ? (
        <div className="space-y-1.5 border-t border-border/40 bg-muted/25 px-3 py-2.5 pl-9">
          {authors ? (
            <p className="text-[11px] leading-relaxed text-foreground/85">{authors}</p>
          ) : null}
          {item.abstract?.trim() ? (
            <p className="max-h-32 overflow-y-auto text-[11px] leading-relaxed text-foreground/90">
              {item.abstract.trim()}
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              检索结果未带摘要，可打开原文判断是否相关。
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            {landing ? (
              <a
                href={landing}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-foreground hover:underline"
              >
                <ExternalLink className="h-3 w-3" />
                {item.openAccessUrl ? "打开 OA 全文" : "打开原文"}
              </a>
            ) : null}
            {doiHref && landing !== doiHref ? (
              <a
                href={doiHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-foreground hover:underline"
              >
                <ExternalLink className="h-3 w-3" />
                DOI
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
