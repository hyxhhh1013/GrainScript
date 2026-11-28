"use client";

import { useState, useCallback, useEffect } from "react";
import type { ProjectData } from "@/contracts/project";
import { StandardSCIPreview } from "@/components/shared/previews/sci-standard";
import { IEEEPreview } from "@/components/shared/previews/ieee";
import { GBT7713Preview } from "@/components/shared/previews/gbt7713";
import { NaturePreview } from "@/components/shared/previews/nature";
import { CASPreview } from "@/components/shared/previews/cas";
import { CitationInspectDialog } from "@/components/shared/citation-inspect-dialog";
import { fetchReferenceSources } from "@/services/references";
import type { ReferenceSourceDetail } from "@/contracts/references";
import { displayAuthorLine } from "@/lib/utils";

interface SCIPreviewProps {
  project: ProjectData;
}

export default function SCIPreview({ project }: SCIPreviewProps) {
  const [citeDialogOpen, setCiteDialogOpen] = useState(false);
  const [selectedCiteNums, setSelectedCiteNums] = useState<number[]>([]);
  const [clickedContext, setClickedContext] = useState<string>("");
  const [sourceDetails, setSourceDetails] = useState<Record<number, ReferenceSourceDetail>>({});
  const [sourceLoading, setSourceLoading] = useState(false);

  const handleCiteClick = useCallback((nums: number[], context?: string) => {
    setSelectedCiteNums(nums);
    setClickedContext(context ?? "");
    setCiteDialogOpen(true);
  }, []);

  useEffect(() => {
    if (!citeDialogOpen || selectedCiteNums.length === 0) return;
    let cancelled = false;
    setSourceLoading(true);
    const fetchResults = async () => {
      try {
        const items = await fetchReferenceSources(project.id, selectedCiteNums, clickedContext || undefined);
        if (cancelled) return;
        const map: Record<number, ReferenceSourceDetail> = {};
        for (const item of items) map[item.refIndex] = item;
        setSourceDetails(map);
      } catch {
        if (!cancelled) setSourceDetails({});
      } finally {
        if (!cancelled) setSourceLoading(false);
      }
    };
    void fetchResults();
    return () => {
      cancelled = true;
    };
  }, [citeDialogOpen, selectedCiteNums, clickedContext, project.id]);

  const template = project.template || "sci";
  const chineseChrome = project.language === "zh" && (template === "sci" || template === "gbt7713");
  const previewProps = {
    project: {
      ...project,
      authors: displayAuthorLine(project.authors, chineseChrome || template === "gbt7713" || template === "cas"),
    },
    onCiteClick: handleCiteClick,
  };

  return (
    <>
      <div className="bg-white shadow-inner min-h-full print:shadow-none print:p-0 pdf-export-container">
        {template === "ieee" ? <IEEEPreview {...previewProps} />
          : template === "cas" ? <CASPreview {...previewProps} />
          : template === "nature" ? <NaturePreview {...previewProps} />
          : chineseChrome || template === "gbt7713" ? <GBT7713Preview {...previewProps} />
          : <StandardSCIPreview {...previewProps} />}
      </div>

      <CitationInspectDialog
        open={citeDialogOpen}
        onOpenChange={setCiteDialogOpen}
        project={project}
        selectedNums={selectedCiteNums}
        clickedContext={clickedContext}
        sourceDetails={sourceDetails}
        sourceLoading={sourceLoading}
      />
    </>
  );
}
