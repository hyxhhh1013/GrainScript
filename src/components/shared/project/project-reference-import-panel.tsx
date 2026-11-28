"use client";

import { useCallback, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { BookMarked, Globe, Library } from "lucide-react";
import { KnowledgeExternalSearch } from "@/components/shared/knowledge/knowledge-external-search";
import { KnowledgeReferencePicker } from "@/components/shared/project/knowledge-reference-picker";

type ImportView = "external" | "knowledge";

interface ProjectReferenceImportPanelProps {
  projectId: string;
  onImported?: () => void;
  className?: string;
}

/** 工作台文献库：与知识库页相同的外部检索 + 知识库条目导入 */
export function ProjectReferenceImportPanel({
  projectId,
  onImported,
  className,
}: ProjectReferenceImportPanelProps) {
  const [view, setView] = useState<ImportView>("external");

  const handleImported = useCallback(() => {
    onImported?.();
  }, [onImported]);

  return (
    <div className={cn("flex h-full min-h-0 flex-col gap-3", className)}>
      <p className="shrink-0 text-[10.5px] leading-relaxed text-muted-foreground">
        检索 OpenAlex / PubMed 等外部库，或从本地知识库 PDF 生成 GB/T 引文并加入<strong className="text-foreground">当前项目</strong>参考文献（与写作扩写使用的列表一致）。
      </p>

      <div className="flex shrink-0 rounded-lg bg-muted p-0.5 self-start">
        <button
          type="button"
          onClick={() => setView("external")}
          className={cn(
            "flex items-center gap-1 rounded-md px-2.5 py-1 text-[10.5px] font-medium transition-all",
            view === "external"
              ? "bg-white text-foreground shadow-2xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Globe className="h-3 w-3" />
          外部检索
        </button>
        <button
          type="button"
          onClick={() => setView("knowledge")}
          className={cn(
            "flex items-center gap-1 rounded-md px-2.5 py-1 text-[10.5px] font-medium transition-all",
            view === "knowledge"
              ? "bg-white text-foreground shadow-2xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Library className="h-3 w-3" />
          知识库 PDF
        </button>
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
        {view === "external" ? (
          <KnowledgeExternalSearch
            fixedProjectId={projectId}
            compact
            onReferenceImported={handleImported}
          />
        ) : (
          <KnowledgeReferencePicker projectId={projectId} onImported={handleImported} />
        )}
      </div>

      <div className="flex shrink-0 items-start gap-2 rounded-lg border border-border/70 bg-muted/25 px-2.5 py-2">
        <BookMarked className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <p className="text-[10.5px] leading-snug text-muted-foreground">
          导入后可在「章节结构」侧栏查看参考文献列表；扩写时新文献会自动进入 RAG 检索范围。
        </p>
      </div>
    </div>
  );
}
