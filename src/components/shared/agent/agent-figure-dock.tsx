"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, ImageIcon, Pencil, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { FigureReviseForm } from "@/components/shared/agent/figure-revise-form";
import type { FigureReviseFormValue, FigureReviseTarget } from "@/contracts/figure-revise";
import type { FigureDockItem } from "@/lib/agent/figures/figure-dock";
import { withReplaceImageUrlParam } from "@/lib/agent/figures/figure-dock";
import { formatFigurePlacementHint } from "@/lib/agent/figures/figure-revise";
import { stashPlotPrefill } from "@/lib/plot-prefill-stash";
import { cn } from "@/lib/utils";

interface AgentFigureDockProps {
  items: FigureDockItem[];
  sectionLabelOf?: (sectionKey?: string) => string | undefined;
  disabled?: boolean;
  /** 当对话流繁忙或有确认/澄清卡时自动收拢为单行迷你条，释放对话视口 */
  autoCompact?: boolean;
  onRevise: (target: FigureReviseTarget, form: FigureReviseFormValue) => void;
  onAdoptIllustration?: (item: FigureDockItem) => void;
  onJumpToSection?: (sectionKey: string) => void;
  projectId?: string;
}

/**
 * 贴在输入框上方的常驻配图坞：最近出图随时「按意见改」/进 /plot，无需翻聊天记录。
 */
export function AgentFigureDock({
  items,
  sectionLabelOf,
  disabled,
  autoCompact = false,
  onRevise,
  onAdoptIllustration,
  onJumpToSection,
  projectId,
}: AgentFigureDockProps) {
  const [userExpanded, setUserExpanded] = useState<boolean>(false);
  const [prevAutoCompact, setPrevAutoCompact] = useState<boolean>(autoCompact);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [revisingId, setRevisingId] = useState<string | null>(null);
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(() => new Set());

  if (autoCompact !== prevAutoCompact) {
    setPrevAutoCompact(autoCompact);
    if (autoCompact) {
      setUserExpanded(false);
    }
  }

  const markBroken = (url: string) => {
    setBrokenUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const collapsed = !userExpanded;

  const active = useMemo(
    () => items.find((x) => x.id === (activeId ?? items[0]?.id)) ?? items[0],
    [items, activeId],
  );

  if (items.length === 0) return null;

  const plotHref = active
    ? withReplaceImageUrlParam(
        active.plotHref
          ?? (projectId && active.imageUrl
            ? `/plot?id=${encodeURIComponent(projectId)}`
            : undefined),
        active.imageUrl,
      )
    : undefined;

  return (
    <div className="shrink-0 border-t border-border/60 bg-white/95 px-3 py-1.5">
      <div className={cn("flex items-center gap-1.5", !collapsed && "mb-1.5")}>
        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-[11px] font-medium text-foreground">配图坞</span>
        <span className="shrink-0 text-[10px] text-muted-foreground">
          最近 {items.length} 张
        </span>
        {collapsed ? (
          <div className="ml-1 flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
            {items.slice(0, 4).map((item) => {
              const isBroken = brokenUrls.has(item.imageUrl);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveId(item.id);
                    setUserExpanded(true);
                  }}
                  className="relative flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded border border-border/70 bg-muted/40 transition-transform hover:scale-105"
                  title={item.title || "点击展开查看配图"}
                >
                  <ImageIcon className="h-3 w-3 text-muted-foreground/60" />
                  {!isBroken ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={item.imageUrl}
                      alt=""
                      onError={() => markBroken(item.imageUrl)}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  ) : null}
                </button>
              );
            })}
            {active?.title ? (
              <span className="ml-1 truncate text-[10.5px] text-muted-foreground">
                {active.title}
              </span>
            ) : null}
          </div>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto h-6 shrink-0 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
          onClick={() => setUserExpanded((prev) => !prev)}
        >
          {collapsed ? "展开" : "收起"}
        </Button>
      </div>
      {!collapsed && active ? (
        <div className="space-y-2">
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {items.map((item) => {
              const on = item.id === active.id;
              const isBroken = brokenUrls.has(item.imageUrl);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveId(item.id);
                    setRevisingId(null);
                  }}
                  className={cn(
                    "relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/30 transition-colors",
                    on
                      ? "border-foreground/70 ring-1 ring-foreground/20"
                      : "border-border/60 hover:border-foreground/35",
                  )}
                  title={item.title || item.imageUrl}
                >
                  <ImageIcon className="h-4 w-4 text-muted-foreground/60" />
                  {!isBroken ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={item.imageUrl}
                      alt=""
                      onError={() => markBroken(item.imageUrl)}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2.5">
            {brokenUrls.has(active.imageUrl) ? (
              <div className="flex h-16 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border bg-muted/30 px-2 text-center">
                <ImageIcon className="h-4 w-4 text-muted-foreground/60" />
                <span className="text-[9.5px] text-muted-foreground">未缓存预览</span>
              </div>
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={active.imageUrl}
                alt=""
                onError={() => markBroken(active.imageUrl)}
                className="h-20 w-auto max-w-[40%] rounded-md border border-border/50 bg-white object-contain"
              />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="truncate text-[11px] font-medium text-foreground">
                {active.title || "未命名图"}
              </p>
              <p className="text-[10px] leading-snug text-muted-foreground">
                {formatFigurePlacementHint({
                  sectionKey: active.sectionKey,
                  insertMode: active.insertMode,
                  sectionLabel: sectionLabelOf?.(active.sectionKey),
                })}
              </p>
              <div className="flex flex-wrap gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 gap-1 px-2 text-[11px]"
                  disabled={disabled}
                  onClick={() =>
                    setRevisingId((id) => (id === active.id ? null : active.id))
                  }
                >
                  <Pencil className="h-3 w-3" />
                  按意见改
                </Button>
                {active.kind === "illustration-candidate" && onAdoptIllustration ? (
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 px-2 text-[11px]"
                    disabled={disabled}
                    onClick={() => onAdoptIllustration(active)}
                  >
                    采用此候选
                  </Button>
                ) : null}
                {plotHref ? (
                  <Link
                    href={plotHref}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => {
                      if (active.figureSpecEnc) {
                        stashPlotPrefill({
                          figureSpecEnc: active.figureSpecEnc,
                          chartAssetId: active.chartAssetId,
                          imageUrl: active.imageUrl,
                          projectId,
                        });
                      }
                    }}
                    className={cn(
                      buttonVariants({ variant: "outline", size: "sm" }),
                      "h-7 gap-1 px-2 text-[11px]",
                    )}
                  >
                    <ExternalLink className="h-3 w-3" />
                    期刊精修
                  </Link>
                ) : null}
                {active.sectionKey && onJumpToSection ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => onJumpToSection(active.sectionKey!)}
                  >
                    查看正文
                  </Button>
                ) : null}
              </div>
            </div>
            {revisingId === active.id ? (
              <button
                type="button"
                className="self-start text-muted-foreground hover:text-foreground"
                onClick={() => setRevisingId(null)}
                aria-label="关闭表单"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          {revisingId === active.id ? (
            <FigureReviseForm
              target={active}
              disabled={disabled}
              onCancel={() => setRevisingId(null)}
              onSubmit={(form) => {
                onRevise(active, form);
                setRevisingId(null);
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
