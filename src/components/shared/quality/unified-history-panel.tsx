"use client";

import { useState, useEffect } from "react";
import { Badge } from "@/components/ui/badge";
import { Loader2, Clock, ClipboardCheck, Search } from "lucide-react";
import { toast } from "sonner";
import { listHistory, getCheckDetail, toCheckResult } from "@/services/plagiarism";
import { getHistory as getReviewHistory } from "@/services/review";
import { riskDotClass } from "@/components/shared/plagiarism/constants";
import type { PlagiarismCheckResult, PlagiarismHistoryItem } from "@/contracts/plagiarism";
import { displayedOverlap, riskFromOverlap } from "@/lib/plagiarism-coverage";
import { ReviewHistoryList } from "@/components/shared/review/review-history-list";

interface UnifiedHistoryPanelProps {
  projectId?: string | null;
  onViewPlagiarism: (result: PlagiarismCheckResult) => void;
}

export function UnifiedHistoryPanel({ projectId, onViewPlagiarism }: UnifiedHistoryPanelProps) {
  const [subTab, setSubTab] = useState<"plagiarism" | "review">("plagiarism");
  const [checks, setChecks] = useState<PlagiarismHistoryItem[]>([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      listHistory({ projectId: projectId || undefined }).then((rows) => setChecks(rows)).catch(() => setChecks([])),
      getReviewHistory(projectId || undefined).then((rows) => setReviewCount(rows.length)).catch(() => setReviewCount(0)),
    ]).finally(() => setLoading(false));
  }, [projectId]);

  const loadCheck = async (id: string) => {
    try {
      const detail = await getCheckDetail(id);
      onViewPlagiarism(toCheckResult(detail));
    } catch {
      toast.error("加载查重详情失败");
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex max-h-[62vh] flex-col gap-3">
      <div className="flex shrink-0 rounded-lg border border-border/70 bg-muted p-0.5">
        <button
          type="button"
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md border py-1.5 text-xs transition-all ${
            subTab === "plagiarism"
              ? "border-border/70 bg-white font-semibold text-foreground shadow-2xs"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => setSubTab("plagiarism")}
        >
          <Search className="h-3.5 w-3.5" />
          查重记录 ({checks.length})
        </button>
        <button
          type="button"
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md border py-1.5 text-xs transition-all ${
            subTab === "review"
              ? "border-border/70 bg-white font-semibold text-foreground shadow-2xs"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => setSubTab("review")}
        >
          <ClipboardCheck className="h-3.5 w-3.5" />
          审查记录 ({reviewCount})
        </button>
      </div>

      {subTab === "plagiarism" ? (
        checks.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/70 bg-muted/15 py-12 text-muted-foreground">
            <Clock className="mb-2 h-7 w-7 opacity-30" />
            <p className="text-xs font-medium">暂无查重记录</p>
          </div>
        ) : (
          <div className="space-y-2 overflow-y-auto">
            {checks.map((c) => {
              const overlap = displayedOverlap(c);
              const risk = overlap.legacy
                ? (overlap.value > 0.35 ? "high" : overlap.value > 0.15 ? "medium" : "low")
                : riskFromOverlap(overlap.value);
              return (
                <button
                  key={c.id}
                  type="button"
                  className="flex w-full items-center gap-3 rounded-xl border border-border/80 bg-white px-4 py-3 text-left shadow-2xs transition-colors hover:bg-muted/30"
                  onClick={() => loadCheck(c.id)}
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${riskDotClass(risk)}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{c.title}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{new Date(c.createdAt).toLocaleString("zh-CN")}</p>
                  </div>
                  <Badge variant="outline" className="text-xs font-medium tabular-nums">
                    {(overlap.value * 100).toFixed(1)}%{overlap.legacy ? " 旧口径" : ""}
                  </Badge>
                  <span className="text-xs tabular-nums text-muted-foreground">{c._count?.matches ?? 0} 项</span>
                </button>
              );
            })}
          </div>
        )
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-border/70 bg-white">
          <ReviewHistoryList projectId={projectId} className="h-full" />
        </div>
      )}
    </div>
  );
}
