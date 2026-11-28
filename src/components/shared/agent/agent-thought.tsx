"use client";

import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Database,
  ExternalLink,
  Loader2,
  Pencil,
  PenLine,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { memo, useEffect, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button, buttonVariants } from "@/components/ui/button";
import { FigureReviseForm } from "@/components/shared/agent/figure-revise-form";
import type { FigureReviseFormValue, FigureReviseTarget } from "@/contracts/figure-revise";
import { withReplaceImageUrlParam } from "@/lib/agent/figures/figure-dock";
import { formatFigurePlacementHint } from "@/lib/agent/figures/figure-revise";
import { stashPlotPrefill } from "@/lib/plot-prefill-stash";
import { compactSummaryBodyForDisplay, splitExecSummary } from "@/lib/agent/split-exec-summary";
import {
  formatToolParamHint,
  humanizeToolNotice,
  humanizeToolObservationSummary,
  isSoftToolNotice,
  resolveJumpableSectionKey,
  resolveToolCategory,
  sectionDisplayName,
  summarizeStepGroupTools,
  toolDisplayName,
  type ToolCategory,
} from "@/lib/agent/ui-progress";
import { cn } from "@/lib/utils";

export { toolDisplayName };

/** 规范化智能体 Markdown：让单换行分隔的 A/B/C 选项、小标题在 CommonMark 下分段清晰 */
function normalizeAgentMarkdown(raw: string): string {
  if (!raw.includes("\n")) return raw;
  const lines = raw.split("\n");
  const out: string[] = [];
  let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      inCode = !inCode;
      out.push(line);
      continue;
    }
    if (!inCode && i > 0) {
      const prevTrimmed = (lines[i - 1] ?? "").trim();
      const isOptionOrSection =
        /^(?:\*\*)?[A-D](?:\*\*)?\s*[:：、.]\s+\S/.test(trimmed)
        || /^(?:\*\*)?(?:本轮结果|下一步可选|下一步建议|下一步请选|当前进度|诊断结论|核查结论)(?:\*\*)?[:：]?$/.test(trimmed)
        || /^(?:你选哪个|请选一个|请问你选)/.test(trimmed);
      if (isOptionOrSection && prevTrimmed.length > 0) {
        out.push("");
      }
    }
    out.push(line);
  }
  return out.join("\n");
}

const MARKDOWN_COMPONENTS: Components = {
  p: ({ children }) => (
    <p className="my-2 first:mt-0 last:mb-0 leading-[1.7]">{children}</p>
  ),
  h1: ({ children }) => (
    <h1 className="mt-4 mb-2 first:mt-0 text-[15px] font-semibold tracking-tight text-foreground">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-4 mb-2 first:mt-0 border-b border-border/50 pb-1 text-[14px] font-semibold tracking-tight text-foreground">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-3.5 mb-1.5 first:mt-0 text-[13.5px] font-semibold tracking-tight text-foreground">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-2.5 mb-1 first:mt-0 text-[13px] font-semibold text-foreground/90">
      {children}
    </h4>
  ),
  ul: ({ children }) => (
    <ul className="my-2 list-disc pl-5 space-y-1.5">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal pl-5 space-y-1.5">{children}</ol>
  ),
  li: ({ children }) => (
    <li className="leading-[1.7] marker:text-muted-foreground/70">{children}</li>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
  code: ({ className, children }) =>
    className ? (
      <code className={cn("font-mono text-xs", className)}>{children}</code>
    ) : (
      <code className="rounded bg-muted/80 px-1.5 py-0.5 font-mono text-[12px] text-foreground/90">
        {children}
      </code>
    ),
  pre: ({ children }) => (
    <pre className="my-2.5 max-w-full overflow-x-auto rounded-lg border border-border/70 bg-muted/45 p-3 text-xs leading-relaxed [&_code]:rounded-none [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-inherit">
      {children}
    </pre>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-2.5 rounded-r-md border-l-2 border-border bg-muted/30 py-1.5 pl-3 pr-2.5 text-muted-foreground">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="my-3 w-full overflow-x-auto rounded-lg border border-border/70">
      <table className="w-full border-collapse text-left text-[12.5px] leading-relaxed">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-muted/50 text-xs font-medium text-foreground/85">
      {children}
    </thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-border/50 bg-white">
      {children}
    </tbody>
  ),
  tr: ({ children }) => (
    <tr className="transition-colors hover:bg-muted/25">{children}</tr>
  ),
  th: ({ children }) => (
    <th className="whitespace-nowrap border-b border-border/70 px-3 py-2 text-left font-semibold text-foreground/85">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-2 align-top text-foreground/85">{children}</td>
  ),
  hr: () => <hr className="my-3.5 border-border/60" />,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
    >
      {children}
    </a>
  ),
};

/** 智能体气泡内 Markdown：适合加宽侧栏的阅读排版（通过 components 直接挂载标准原子类） */
export const AgentMarkdown = memo(function AgentMarkdown({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const normalized = normalizeAgentMarkdown(content);
  return (
    <div
      className={cn(
        "max-w-none break-words text-[13.5px] leading-relaxed text-foreground/90",
        className,
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
        {normalized}
      </ReactMarkdown>
    </div>
  );
});

interface AgentThoughtProps {
  text: string;
  /** 中间思考默认折叠，减少占屏；变化时跟随（最新展开、变旧收起） */
  defaultOpen?: boolean;
  /** 真流式：文本正在逐 token 到达，直接展示（纯文本 + 光标），不重放打字机 */
  streaming?: boolean;
}

/** 过程思考：默认折叠为一行预览；真流式时展示递增文本 + 光标 */
export const AgentThought = memo(function AgentThought({
  text,
  defaultOpen = false,
  streaming = false,
}: AgentThoughtProps) {
  const [open, setOpen] = useState(defaultOpen);
  // 双向跟随：成为最新时展开，变旧时自动收起（避免长对话堆满展开的思考气泡）
  useEffect(() => {
    setOpen(defaultOpen);
  }, [defaultOpen]);

  const preview = text.replace(/\s+/g, " ").trim();

  return (
    <div className="w-full max-w-full overflow-hidden rounded-xl border border-border/60 bg-muted/25 text-[13px] transition-colors">
      <button
        type="button"
        className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/40"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? (
          <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        {open ? (
          <div className="min-w-0 flex-1">
            {streaming ? (
              <p className="min-w-0 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-foreground/75">
                {text}
                <span className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[0.15em] animate-pulse rounded-full bg-foreground/60" />
              </p>
            ) : (
              <AgentMarkdown content={text} className="text-[12px] leading-relaxed text-foreground/75" />
            )}
          </div>
        ) : (
          <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
            {preview.length > 72 ? `${preview.slice(0, 72)}…` : preview}
          </span>
        )}
      </button>
    </div>
  );
});

/** 将执行摘要中的 [tool_name] 与英文小节键名转为易读中文 */
function humanizeExecSummaryText(raw: string): string {
  const withTools = raw.replace(/\[([a-z0-9_]+)\]/gi, (_, tool: string) => {
    const label = toolDisplayName(tool);
    return `[${label}]`;
  });
  return humanizeToolObservationSummary(withTools) ?? withTools;
}

/** 最终回复气泡：正文正常字号；执行摘要小字浅色，不抢主阅读 */
export const AgentSummaryContent = memo(function AgentSummaryContent({
  text,
}: {
  text?: string | null;
}) {
  const { body, execSummary } = splitExecSummary(text);
  const displayBody = body ? compactSummaryBodyForDisplay(body) : "";
  const formattedExecSummary = execSummary ? humanizeExecSummaryText(execSummary) : null;
  if (!displayBody && !formattedExecSummary) {
    return (
      <p className="text-[13.5px] leading-relaxed text-foreground/90">
        {typeof text === "string" && text.trim() ? text : "任务已完成。"}
      </p>
    );
  }
  return (
    <div className="space-y-0">
      {displayBody ? <AgentMarkdown content={displayBody} /> : null}
      {formattedExecSummary ? (
        displayBody ? (
          <details className="group mt-2.5 border-t border-border/50 pt-2">
            <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-muted-foreground/80 select-none hover:text-foreground">
              <ChevronRight className="h-3 w-3 transition-transform group-open:rotate-90" />
              <span>执行摘要</span>
            </summary>
            <div className="mt-1.5 max-h-36 overflow-y-auto rounded-md bg-muted/35 px-2.5 py-2 whitespace-pre-wrap break-words font-sans text-[11px] leading-[1.55] text-muted-foreground">
              {formattedExecSummary}
            </div>
          </details>
        ) : (
          <div className="rounded-lg border border-border/60 bg-muted/35 px-3 py-2">
            <p className="mb-1 text-[10px] font-medium tracking-wide text-muted-foreground/80">
              执行摘要
            </p>
            <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-sans text-[11px] leading-[1.55] text-muted-foreground">
              {formattedExecSummary}
            </div>
          </div>
        )
      ) : null}
    </div>
  );
});

function ToolCategoryIcon({
  category,
  className,
}: {
  category: ToolCategory;
  className?: string;
}) {
  switch (category) {
    case "search":
      return <BookOpen className={className} />;
    case "write":
      return <PenLine className={className} />;
    case "figure":
      return <BarChart3 className={className} />;
    case "review":
      return <ShieldCheck className={className} />;
    case "data":
      return <Database className={className} />;
    default:
      return <Compass className={className} />;
  }
}

interface AgentActionProps {
  tool: string;
  params: Record<string, unknown>;
  summary?: string;
  error?: string;
  imageUrl?: string;
  /** /plot 深链：在绘图页精修 */
  plotHref?: string;
  /** 精修回放快照（点击时写入 sessionStorage） */
  figureSpecEnc?: string;
  chartAssetId?: string;
  projectId?: string;
  /** 就地改图旧 URL */
  replaceImageUrl?: string;
  sectionKey?: string;
  insertMode?: string;
  sectionLabel?: string;
  /** 「按意见改」→ 结构化表单提交 */
  onReviseFigure?: (target: FigureReviseTarget, form: FigureReviseFormValue) => void;
  /** 跳到正文对应章节（节末落盘时可核对） */
  onJumpToSection?: (sectionKey: string) => void;
  /** 尚无 observation：进行中 */
  pending?: boolean;
}

/** 工具步骤卡：语义分类图标 + 避免无内容假展开 + 写节后一键直达章节 */
export const AgentActionCard = memo(function AgentActionCard({
  tool,
  params,
  summary,
  error,
  imageUrl,
  plotHref,
  figureSpecEnc,
  chartAssetId,
  projectId,
  replaceImageUrl,
  sectionKey,
  insertMode,
  sectionLabel,
  onReviseFigure,
  onJumpToSection,
  pending = false,
}: AgentActionProps) {
  const soft = isSoftToolNotice(error);
  const category = resolveToolCategory(tool);
  const isFigureCard =
    Boolean(imageUrl)
    && (tool === "draft_mechanism_figure"
      || tool === "generate_chart"
      || tool === "plot_peak_stack"
      || tool === "plot_panel_grid"
      || tool === "plot_curve_overlay"
      || tool === "illustrate_mechanism_figure"
      || tool === "generate_xrd_analysis");
  const [open, setOpen] = useState(
    (Boolean(imageUrl) || isFigureCard) && !error && !soft,
  );
  const [revising, setRevising] = useState(false);
  const [imgError, setImgError] = useState(false);
  const label = toolDisplayName(tool);
  const hint = formatToolParamHint(tool, params);
  const humanizedSummary = humanizeToolObservationSummary(summary);
  const displayDetail = error
    ? soft
      ? humanizeToolNotice(error)
      : error
    : humanizedSummary;
  const hasRawParams = Object.keys(params).length > 0;
  const hasLongSummary =
    Boolean(humanizedSummary && (humanizedSummary.length > 42 || humanizedSummary.includes("\n")));
  // 只有存在可读详情（长结果、图片、绘图链接或错误）时才展示主展开箭头，避免点开只有空白+JSON
  const hasDetail =
    hasLongSummary || Boolean(error) || (Boolean(imageUrl) && !imgError) || Boolean(plotHref);
  const jumpSectionKey =
    !pending && !error && !isFigureCard
      ? resolveJumpableSectionKey(tool, params, sectionKey)
      : null;

  return (
    <div
      className={cn(
        "w-full max-w-full overflow-hidden rounded-lg border text-xs transition-colors",
        pending
          ? "border-border bg-white shadow-2xs"
          : soft
            ? "border-border/60 bg-muted/30"
            : error
              ? "border-destructive/35 bg-destructive/[0.04]"
              : "border-border/60 bg-white hover:border-border",
      )}
    >
      <div className="flex w-full items-center gap-1.5 px-2.5 py-1.5">
        <button
          type="button"
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1.5 text-left",
            !hasDetail && "cursor-default",
          )}
          onClick={() => hasDetail && setOpen((v) => !v)}
          disabled={!hasDetail}
        >
          {pending ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
          ) : error && !soft ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
          ) : (
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-muted/70 text-foreground/75">
              <ToolCategoryIcon category={category} className="h-2.5 w-2.5" />
            </span>
          )}
          <span className="shrink-0 whitespace-nowrap font-medium text-foreground/90">
            {label}
          </span>
          {hint ? (
            <>
              <span className="shrink-0 text-border">·</span>
              <span className="min-w-0 max-w-[38%] truncate text-muted-foreground" title={hint}>
                {hint}
              </span>
            </>
          ) : null}
          {displayDetail ? (
            <>
              <span className="shrink-0 text-border">·</span>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate",
                  soft
                    ? "text-foreground/75"
                    : error
                      ? "text-destructive"
                      : "text-muted-foreground",
                )}
                title={displayDetail}
              >
                {displayDetail}
              </span>
            </>
          ) : pending ? (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">进行中</span>
          ) : null}
          {hasDetail ? (
            open ? (
              <ChevronDown className="ml-auto h-3 w-3 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="ml-auto h-3 w-3 shrink-0 text-muted-foreground" />
            )
          ) : null}
        </button>
        {jumpSectionKey && onJumpToSection ? (
          <button
            type="button"
            onClick={() => onJumpToSection(jumpSectionKey)}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border/80 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
            title={`定位到「${sectionDisplayName(jumpSectionKey)}」章节`}
          >
            查看{sectionDisplayName(jumpSectionKey)}
            <ArrowUpRight className="h-2.5 w-2.5" />
          </button>
        ) : null}
      </div>
      {open && hasDetail ? (
        <div className="space-y-1.5 border-t border-border/60 bg-muted/20 px-2.5 py-2 text-[11px]">
          {imageUrl && !imgError ? (
            // eslint-disable-next-line @next/next/no-img-element -- 本地 /api/charts 动态图
            <img
              src={imageUrl}
              alt=""
              onError={() => setImgError(true)}
              className="max-h-48 w-auto max-w-full rounded-md border border-border/60 bg-white object-contain"
            />
          ) : null}
          {hasLongSummary && !error ? (
            <p className="whitespace-pre-wrap break-words leading-relaxed text-foreground/85">
              {humanizedSummary}
            </p>
          ) : null}
          {isFigureCard ? (
            <div className="space-y-1.5 pt-0.5">
              <p className="text-[10px] leading-snug text-muted-foreground">
                {formatFigurePlacementHint({
                  sectionKey:
                    sectionKey
                    || (typeof params.sectionKey === "string" ? params.sectionKey : undefined),
                  insertMode,
                  sectionLabel,
                })}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {(() => {
                  // 无 plotHref 时不落空 /plot（否则进页无数据可编辑）
                  const href = plotHref
                    ? (imageUrl
                        ? withReplaceImageUrlParam(plotHref, imageUrl)
                        : plotHref)
                    : undefined;
                  if (!href) return null;
                  return (
                    <Link
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => {
                        if (figureSpecEnc) {
                          stashPlotPrefill({
                            figureSpecEnc,
                            chartAssetId,
                            imageUrl,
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
                      在绘图页精修
                    </Link>
                  );
                })()}
                {onReviseFigure && imageUrl && !revising ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-7 gap-1 px-2 text-[11px]"
                    onClick={() => setRevising(true)}
                  >
                    <Pencil className="h-3 w-3" />
                    按意见改
                  </Button>
                ) : null}
                {sectionKey && onJumpToSection ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => onJumpToSection(sectionKey)}
                  >
                    查看正文位置
                  </Button>
                ) : null}
              </div>
              {revising && onReviseFigure && imageUrl ? (
                <FigureReviseForm
                  target={{
                    imageUrl,
                    replaceImageUrl: replaceImageUrl ?? imageUrl,
                    title:
                      typeof params.title === "string"
                        ? params.title
                        : typeof params.caption === "string"
                          ? params.caption
                          : undefined,
                    sectionKey:
                      sectionKey
                      || (typeof params.sectionKey === "string"
                        ? params.sectionKey
                        : undefined),
                    insertMode,
                    plotHref,
                  }}
                  onCancel={() => setRevising(false)}
                  onSubmit={(form) => {
                    onReviseFigure(
                      {
                        imageUrl,
                        replaceImageUrl: replaceImageUrl ?? imageUrl,
                        title:
                          typeof params.title === "string"
                            ? params.title
                            : typeof params.caption === "string"
                              ? params.caption
                              : undefined,
                        sectionKey:
                          sectionKey
                          || (typeof params.sectionKey === "string"
                            ? params.sectionKey
                            : undefined),
                        insertMode,
                        plotHref,
                      },
                      form,
                    );
                    setRevising(false);
                  }}
                />
              ) : null}
              <span className="text-[10px] text-muted-foreground">
                Agent 出的是可编辑草稿；小改用表单，重精修进绘图页
              </span>
            </div>
          ) : null}
          {error && soft ? (
            <p className="text-[#3d4f46]">{humanizeToolNotice(error)}</p>
          ) : null}
          {error && !soft ? <p className="text-destructive">{error}</p> : null}
          {hasRawParams ? (
            <details className="group">
              <summary className="cursor-pointer text-[10px] text-muted-foreground/80 hover:text-muted-foreground">
                技术详情
              </summary>
              <pre className="mt-1 max-h-28 overflow-auto rounded border border-border/60 bg-white p-1.5 text-[10px] text-muted-foreground">
                {JSON.stringify(params, null, 2)}
              </pre>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

/**
 * 连续中间过程（思考 + 工具调用）聚合时间轴：
 * - 运行中且尚未出最终回复时默认展开，实时展示执行轨迹
 * - 本轮回复（summary）到达后自动折叠为一行步骤摘要，避免长工具流刷屏
 */
export const AgentStepGroup = memo(function AgentStepGroup({
  tools,
  stepCount,
  thoughtCount,
  pending = false,
  defaultOpen = false,
  children,
}: {
  tools: ReadonlyArray<string>;
  stepCount: number;
  thoughtCount: number;
  pending?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    setOpen(defaultOpen);
  }, [defaultOpen]);

  const summaryLine = summarizeStepGroupTools(tools);
  const badgeText = pending
    ? `正在执行 · 第 ${Math.max(1, stepCount)} 步`
    : stepCount > 0
      ? `已完成 ${stepCount} 个步骤`
      : `已完成 ${thoughtCount} 段分析`;

  return (
    <div
      className={cn(
        "w-full max-w-full overflow-hidden rounded-xl border text-xs transition-colors",
        pending
          ? "border-border bg-white shadow-2xs"
          : "border-border/70 bg-muted/30",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/50"
      >
        {pending ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1a8a5a]" />
        )}
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
            pending
              ? "bg-muted text-foreground"
              : "border border-border/70 bg-white text-foreground/85",
          )}
        >
          {badgeText}
        </span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground" title={summaryLine}>
          {summaryLine}
        </span>
        <span className="shrink-0 text-[10px] font-medium text-muted-foreground/80">
          {open ? "收起" : "明细"}
        </span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
      </button>
      {open ? (
        <div className="border-t border-border/60 bg-white px-3 py-2.5">
          <div className="ml-1.5 space-y-1.5 border-l-2 border-border pl-2.5">
            {children}
          </div>
        </div>
      ) : null}
    </div>
  );
});

/**
 * 流式回复气泡：直接以正文 Markdown 卡片样式实时流式渲染，
 * 避免从灰色 12px 思考框突然跳变为白色 13.5px 回复卡片。
 */
export const AgentStreamingReply = memo(function AgentStreamingReply({
  text,
}: {
  text: string;
}) {
  // 剥离模型偶发附带的未闭合或已闭合 ```json 工具块，只展示面向用户的自然语言流
  const cleaned = text.replace(/```json[\s\S]*?(?:```|$)/gi, "").trim();
  const display = cleaned || text.trim();

  return (
    <div className="rounded-2xl rounded-bl-md border border-border/70 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
        <Sparkles className="h-3 w-3 animate-pulse text-[#1a8a5a]" />
        <span>正在回复…</span>
      </div>
      <div className="relative">
        <AgentMarkdown content={display} />
        <span
          className="mt-1 inline-block h-3.5 w-[2px] animate-pulse rounded-full bg-foreground/75"
          aria-hidden
        />
      </div>
    </div>
  );
});

/** 对话流底部：实时说明助手在干什么（带耗时秒表，消除假死焦虑） */
export function AgentWorkingIndicator({ label }: { label: string }) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setElapsedSec(0);
    const timer = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [label]);

  return (
    <div
      className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
      role="status"
      aria-live="polite"
    >
      <span className="relative flex h-2 w-2 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#1a8a5a]/45" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-[#1a8a5a]" />
      </span>
      <p className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-foreground">{label}</p>
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-muted/80 px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-muted-foreground">
        {elapsedSec >= 1 ? `${elapsedSec}s` : "执行中"}
      </span>
    </div>
  );
}
