"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { DIALOG_WORK } from "@/components/ui/dialog-sizes";
import {
  Loader2, AlertTriangle, CheckCheck, XCircle, RefreshCw,
  Wand2, Check, EyeOff, ArrowRight, ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import type { ProjectData } from "@/contracts/project";
import { mergeEditorIntoProject, collectProjectSectionEntries } from "@/lib/export-content";
import { useConsistency } from "@/hooks/use-consistency";
import type { FixableIssue } from "@/contracts/consistency";
import { getProjectWritingMode, getSectionLabelForMode } from "@/lib/section-registry";
import { cn } from "@/lib/utils";

interface WorkbenchConsistencyDialogProps {
  open: boolean;
  onClose: () => void;
  project: ProjectData;
  activeSection: string;
  editingContent: string;
  onApplyFix?: (content: string, sectionKey: string) => void;
  onJumpToSection?: (sectionKey: string) => void;
}

function typeLabel(type: string): string {
  const map: Record<string, string> = {
    terminology: "术语", data: "数据", logic: "逻辑",
    conclusion: "结论", citation: "引用", overclaim: "过度推断",
  };
  return map[type] || "引用";
}

function severityLabel(severity: string): string {
  if (severity === "high") return "高优";
  if (severity === "medium") return "中优";
  return "低优";
}

function severityBadgeClass(severity: string): string {
  if (severity === "high") return "border-red-200 bg-red-50 text-red-800";
  if (severity === "medium") return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-border/80 bg-muted/50 text-muted-foreground";
}

export function WorkbenchConsistencyDialog({
  open, onClose, project, activeSection, editingContent,
  onApplyFix, onJumpToSection,
}: WorkbenchConsistencyDialogProps) {
  const ctrl = useConsistency();
  const [fixedContents, setFixedContents] = useState<Record<number, string>>({});

  const handleCheck = async () => {
    const merged = mergeEditorIntoProject(project, activeSection, editingContent);
    const sections = collectProjectSectionEntries(merged);

    if (sections.length < 2) {
      toast.error("至少需要 2 个章节有内容才能进行一致性检查");
      return;
    }

    setFixedContents({});
    const contentMap: Record<string, string> = {};
    sections.forEach(s => { contentMap[s.key] = s.content; });

    // 解析数据证据声明
    let dataClaims: { id: string; text: string; values: Record<string, number | string> }[] | undefined;
    try {
      if (merged.dataClaims) {
        dataClaims = JSON.parse(merged.dataClaims);
      }
    } catch { /* ignore */ }

    const r = await ctrl.check(merged.title, contentMap, merged.outline, dataClaims, merged.mode);
    if (r.passed) toast.success("一致性检查通过！");
    else toast.warning(`发现 ${r.issues.length} 个一致性问题`);
  };

  useEffect(() => {
    if (open) { ctrl.reset(); handleCheck(); }
  }, [open]);

  const handleFix = async (index: number) => {
    const merged = mergeEditorIntoProject(project, activeSection, editingContent);
    const sections: Record<string, string> = {};
    for (const { key, content } of collectProjectSectionEntries(merged)) {
      sections[key] = content;
    }

    if (Object.keys(sections).length === 0) {
      toast.error("没有可用的章节内容");
      return;
    }

    const result = await ctrl.fixIssue(index, sections, merged.title, merged.outline, merged.mode);
    if (result) {
      setFixedContents(prev => ({ ...prev, [index]: result }));
      toast.success("AI 修复完成，请预览后应用");
    } else {
      toast.error("修复失败，请重试");
    }
  };

  const handleApply = (index: number) => {
    const issue = ctrl.report?.issues[index];
    const content = fixedContents[index];
    if (!issue || !content) return;

    const sectionKey = issue.sections[0] || "introduction";
    onApplyFix?.(content, sectionKey);
    ctrl.applyFix(index);
    const label = getSectionLabelForMode(sectionKey, getProjectWritingMode(project.mode));
    toast.success(`已应用到「${label}」`);
  };

  const handleJump = (sectionKey: string) => {
    onJumpToSection?.(sectionKey);
    const label = getSectionLabelForMode(sectionKey, getProjectWritingMode(project.mode));
    toast.info(`已跳转到「${label}」`);
  };

  const writingMode = getProjectWritingMode(project.mode);
  const fixedCount = ctrl.report?.issues.filter(i => i.status === "fixed").length || 0;
  const totalCount = ctrl.report?.issues.length || 0;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className={cn(DIALOG_WORK, "bg-white")}>
        <DialogHeader className="shrink-0">
          <div className="border-b border-border/70 bg-white px-6 pt-5 pb-4 pr-14">
            <DialogTitle className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              跨章节一致性检查
              {totalCount > 0 && (
                <span className="ml-auto rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  已修复 {fixedCount}/{totalCount}
                </span>
              )}
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[12px] text-muted-foreground">
              检查各章节之间的术语、数据、逻辑及引用一致性
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto bg-muted/20 px-6 py-5">
          {ctrl.isChecking ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-white py-16">
              <Loader2 className="h-7 w-7 animate-spin text-foreground/70" />
              <p className="text-xs text-muted-foreground">正在逐章对比分析...</p>
            </div>
          ) : ctrl.report ? (
            <div className="space-y-4">
              <div className={cn(
                "rounded-xl border bg-white p-4 shadow-2xs",
                ctrl.report.passed ? "border-emerald-200/80" : "border-border/80",
              )}>
                <div className="flex items-center gap-3">
                  {ctrl.report.passed ? (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700">
                      <CheckCheck className="h-5 w-5" />
                    </span>
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-700">
                      <XCircle className="h-5 w-5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">
                      {ctrl.report.passed ? "一致性检查通过" : `发现 ${totalCount} 个一致性问题`}
                    </p>
                    {ctrl.report.summary ? (
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{ctrl.report.summary}</p>
                    ) : null}
                  </div>
                </div>
                {totalCount > 0 && (
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-300"
                      style={{ width: `${totalCount > 0 ? (fixedCount / totalCount) * 100 : 0}%` }}
                    />
                  </div>
                )}
              </div>

              {totalCount > 0 && (
                <div className="space-y-3">
                  {ctrl.report.issues.map((issue: FixableIssue, idx: number) => (
                    <div
                      key={idx}
                      className={cn(
                        "rounded-xl border bg-white p-4 shadow-2xs transition-opacity",
                        issue.status === "dismissed"
                          ? "border-border/60 opacity-45"
                          : issue.status === "fixed"
                            ? "border-emerald-200/80 opacity-75"
                            : "border-border/80",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className={cn(
                            "rounded border px-2 py-0.5 text-[10.5px] font-medium",
                            severityBadgeClass(issue.severity),
                          )}>
                            {severityLabel(issue.severity)}
                          </span>
                          <span className="rounded border border-border/70 bg-muted/40 px-2 py-0.5 text-[10.5px] font-medium text-foreground/80">
                            {typeLabel(issue.type)}
                          </span>
                          {issue.status === "fixed" && (
                            <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-800">
                              已修复
                            </span>
                          )}
                          {issue.status === "fixing" && (
                            <span className="flex items-center gap-1 rounded border border-border/70 bg-muted/40 px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                              <Loader2 className="h-2.5 w-2.5 animate-spin" /> 修复中
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="mt-2.5 text-[12.5px] leading-relaxed text-foreground">{issue.description}</p>
                      {issue.sections.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {issue.sections.map((s, si) => (
                            <button
                              key={si}
                              type="button"
                              onClick={() => handleJump(s)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-muted/35 px-2 py-0.5 text-[11px] font-medium text-foreground/80 transition-colors hover:bg-muted/70 hover:text-foreground"
                            >
                              {getSectionLabelForMode(s, writingMode)}
                              <ExternalLink className="h-2.5 w-2.5 text-muted-foreground" />
                            </button>
                          ))}
                        </div>
                      )}
                      {issue.suggestion && (
                        <p className="mt-2.5 border-t border-border/50 pt-2 text-[11.5px] leading-relaxed text-muted-foreground">
                          建议：{issue.suggestion}
                        </p>
                      )}

                      {/* AI 修复结果预览 */}
                      {fixedContents[idx] && (
                        <div className="mt-2.5 max-h-36 overflow-y-auto rounded-lg border border-border/70 bg-muted/25 p-3 text-[11.5px] leading-relaxed text-foreground/85">
                          {fixedContents[idx]}
                        </div>
                      )}

                      {/* 操作按钮 */}
                      {issue.status !== "fixed" && issue.status !== "dismissed" && (
                        <div className="mt-3 flex gap-2 border-t border-border/50 pt-2.5">
                          {!fixedContents[idx] ? (
                            <Button
                              size="sm"
                              variant="default"
                              className="h-7 text-[11px]"
                              disabled={ctrl.fixingIssueIndex === idx}
                              onClick={() => handleFix(idx)}
                            >
                              {ctrl.fixingIssueIndex === idx ? (
                                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                              ) : (
                                <Wand2 className="mr-1 h-3 w-3" />
                              )}
                              AI 修复
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="default"
                              className="h-7 text-[11px]"
                              onClick={() => handleApply(idx)}
                            >
                              <Check className="mr-1 h-3 w-3" /> 应用到章节
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 bg-white text-[11px]"
                            onClick={() => handleJump(issue.sections[0] || "introduction")}
                          >
                            <ArrowRight className="mr-1 h-3 w-3" /> 跳转
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-[11px] text-muted-foreground"
                            onClick={() => ctrl.dismissIssue(idx)}
                          >
                            <EyeOff className="mr-1 h-3 w-3" /> 忽略
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border/70 bg-white py-16">
              <AlertTriangle className="h-7 w-7 text-muted-foreground/35" />
              <p className="text-xs text-muted-foreground">准备执行检查...</p>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t border-border/70 bg-white px-6 py-3.5">
          <Button variant="outline" onClick={onClose}>关闭</Button>
          {ctrl.report && !ctrl.isChecking && (
            <Button variant="default" onClick={handleCheck}>
              <RefreshCw className="mr-1 h-3.5 w-3.5" /> 重新检查
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
