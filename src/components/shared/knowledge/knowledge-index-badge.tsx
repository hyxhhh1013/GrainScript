"use client";

import { Badge } from "@/components/ui/badge";
import {
  getKnowledgeIndexStatus,
  type KnowledgeFileRecord,
} from "@/contracts/knowledge";

const STATUS_CLASS: Record<
  ReturnType<typeof getKnowledgeIndexStatus>["status"],
  string
> = {
  ready: "border-emerald-200 bg-emerald-50 text-emerald-700",
  partial: "border-border/80 bg-muted/60 text-muted-foreground",
  unindexed: "border-amber-200 bg-amber-50 text-amber-700",
};

interface KnowledgeIndexBadgeProps {
  file: Pick<KnowledgeFileRecord, "chunkCount" | "bib" | "bibEdited" | "documentType" | "parseWarning"> & {
    hasPdfOnDisk?: boolean;
    size?: number;
  };
}

export function KnowledgeIndexBadge({ file }: KnowledgeIndexBadgeProps) {
  const info = getKnowledgeIndexStatus(file);

  return (
    <Badge
      variant="outline"
      className={`text-[11px] font-medium py-0.5 px-2 shrink-0 ${STATUS_CLASS[info.status]}`}
      title={info.missingFields.length > 0 ? `缺少：${info.missingFields.join("、")}` : undefined}
    >
      {info.label}
    </Badge>
  );
}
