"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { patchSection } from "@/services/review";
import { toast } from "sonner";
import { resolveIssueSectionKey } from "@/lib/quality-sections";
import type { FixableReviewIssue, IssueStatus, ReviewDimension, ReviewIssue } from "@/contracts/review";

const SEVERITY_CONFIG = {
  high: { color: "border-red-200 bg-red-50 text-red-800", icon: XCircle, label: "高优" },
  medium: { color: "border-amber-200 bg-amber-50 text-amber-800", icon: AlertTriangle, label: "中优" },
  low: { color: "border-border/80 bg-muted/50 text-muted-foreground", icon: CheckCircle2, label: "低优" },
};

export const ISSUE_TYPE_LABELS: Record<string, string> = {
  slang: "口语化用词",
  terminology: "术语一致性",
  sentence: "句式规范",
  vague: "模糊表述",
  formula: "公式符号",
  evidence: "论据支撑",
  logic: "逻辑推理",
  causality: "因果关系",
  overclaim: "过度声称",
  counter: "反面论证",
  criticism: "批判性深度",
  section: "章节完整性",
  figure_ref: "图表引用",
  reference: "文献格式",
  abstract: "摘要规范",
  keywords: "关键词",
  fake_citation: "引用真实性",
  data_inconsistency: "数据一致性",
  stats_misuse: "统计方法",
  reproducibility: "可复现性",
  suspicious_result: "可疑结果",
  verbatim_copy: "疑似照搬",
  data_misattribution: "数据归属",
  uncited_data: "未标注来源",
  synthesis_gap: "综合不足",
};

export function issueTypeLabel(type: string): string {
  return ISSUE_TYPE_LABELS[type] ?? type;
}

interface ReviewIssueCardProps {
  issue: FixableReviewIssue | (ReviewIssue & { status?: IssueStatus; fixedContent?: string });
  dimension: ReviewDimension;
  index: number;
  sections: Array<{ key: string; title: string; content: string }>;
  projectId?: string;
  onFix: () => void;
  onDismiss: () => void;
  onApply: () => void;
  /** 阅读桌里写明这是整章替换 */
  applyLabel?: string;
}

export function ReviewIssueCard({
  issue,
  dimension: _dimension,
  index: _index,
  sections,
  projectId,
  onFix,
  onDismiss,
  onApply,
  applyLabel = "接受并写回章节",
}: ReviewIssueCardProps) {
  const severityConfig = SEVERITY_CONFIG[issue.severity] ?? SEVERITY_CONFIG.medium;
  const SeverityIcon = severityConfig.icon;
  const issueStatus = (issue as FixableReviewIssue).status || "open";
  const fixedContent = (issue as FixableReviewIssue).fixedContent;
  const mappedKey = resolveIssueSectionKey(issue, sections);
  const mappedTitle = sections.find((s) => s.key === mappedKey)?.title;

  const handleApply = () => {
    onApply();
    if (!projectId || !fixedContent) return;
    const targetKey = mappedKey ?? sections[0]?.key;
    if (!targetKey) return;
    patchSection(projectId, targetKey, fixedContent).then(() => {
      toast.success(`已写入「${mappedTitle ?? targetKey}」`);
    }).catch((e: unknown) => {
      toast.error(e instanceof Error ? e.message : "保存失败");
    });
  };

  return (
    <div
      className={cn(
        "rounded-xl border bg-white p-3.5 shadow-2xs transition-opacity",
        issueStatus === "fixed"
          ? "border-emerald-200/80 opacity-80"
          : issueStatus === "dismissed"
            ? "border-border/60 opacity-45"
            : "border-border/80",
      )}
    >
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className={cn("text-[10.5px] font-medium", severityConfig.color)}>
          <SeverityIcon className="mr-1 h-3 w-3" />
          {severityConfig.label}
        </Badge>
        <Badge variant="secondary" className="border border-border/60 bg-muted/40 text-[10.5px] font-medium text-foreground/80">
          {issueTypeLabel(issue.type)}
        </Badge>
        {issueStatus === "fixed" && (
          <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[10.5px] text-emerald-800">已修复</Badge>
        )}
        {issueStatus === "dismissed" && <Badge variant="outline" className="text-[10.5px]">已忽略</Badge>}
        {issueStatus === "fixing" && (
          <Badge variant="outline" className="text-[10.5px]">
            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            生成中
          </Badge>
        )}
      </div>
      <p className="mb-1 text-[13px] font-medium leading-relaxed text-foreground">{issue.description}</p>
      <p className="mb-2.5 text-[11px] text-muted-foreground">
        {issue.location}
        {mappedTitle && <span className="ml-1 font-medium text-foreground/80">→ {mappedTitle}</span>}
      </p>
      {issue.originalText && (
        <div className="mb-2 rounded-lg border border-border/60 bg-muted/25 p-2.5 text-xs leading-relaxed text-foreground/85">
          <span className="font-semibold text-muted-foreground">原文：</span>
          {issue.originalText}
        </div>
      )}
      {issue.suggestion && (
        <div className="rounded-lg border border-border/60 bg-muted/15 p-2.5 text-xs leading-relaxed text-foreground/85">
          <span className="font-semibold text-foreground">建议：</span>
          {issue.suggestion}
        </div>
      )}
      {fixedContent && (
        <div className="mt-2 rounded-lg border border-emerald-200/80 bg-emerald-50/50 p-2.5 text-xs leading-relaxed text-foreground">
          <span className="font-semibold text-emerald-800">修复稿：</span>
          {fixedContent}
        </div>
      )}

      {issueStatus === "open" && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-border/50 pt-2.5">
          <Button size="sm" variant="outline" className="h-7 bg-white text-xs" onClick={onFix}>生成修复</Button>
          {fixedContent && (
            <Button size="sm" className="h-7 text-xs" onClick={handleApply}>
              {applyLabel}
            </Button>
          )}
          <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground" onClick={onDismiss}>忽略</Button>
        </div>
      )}
    </div>
  );
}
