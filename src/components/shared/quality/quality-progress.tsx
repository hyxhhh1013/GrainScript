"use client";

import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { STAGE_PROGRESS } from "@/components/shared/plagiarism/constants";
import type { PlagiarismStage } from "@/hooks/use-plagiarism-check";

interface QualityCheckProgressProps {
  checking: boolean;
  stage: PlagiarismStage | null;
  className?: string;
}

export function QualityCheckProgress({ checking, stage, className }: QualityCheckProgressProps) {
  if (!checking || !stage) return null;
  const pct = STAGE_PROGRESS[stage.stage] ?? 40;

  return (
    <div className={cn("rounded-xl border border-border/80 bg-muted/25 px-3.5 py-2.5", className)}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">{stage.label}</span>
        <span className="flex items-center gap-1.5 text-[10.5px] font-medium tabular-nums text-muted-foreground">
          {pct}%
          <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground/70" />
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
