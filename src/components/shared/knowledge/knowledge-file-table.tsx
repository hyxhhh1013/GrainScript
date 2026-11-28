"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Loader2,
  FileText,
  AlertCircle,
  Tag,
  Database,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Edit3,
  ExternalLink,
} from "lucide-react";
import {
  canOpenKnowledgePdf,
  getDocumentTypeLabel,
  getKnowledgeAuthorLine,
  getKnowledgeCleanJournal,
  getKnowledgeDisplayTitle,
  getKnowledgeMetricsLine,
  getKnowledgeVolumeIssueLine,
  normalizeKnowledgeDoiUrl,
} from "@/contracts/knowledge";
import { KnowledgeBibSummary } from "@/components/shared/knowledge/knowledge-bib-summary";
import { KnowledgeIndexBadge } from "@/components/shared/knowledge/knowledge-index-badge";
import { KnowledgeFileRowActions } from "@/components/shared/knowledge/knowledge-file-row-actions";
import type { UseKnowledgeListReturn } from "@/hooks/use-knowledge-list";
import type { KnowledgeFile } from "@/services/knowledge";
import type { ReindexRequest } from "@/contracts/reindex";

interface KnowledgeFileTableProps {
  router: { push: (href: string) => void };
  kb: Pick<
    UseKnowledgeListReturn,
    | "files"
    | "isLoading"
    | "selectedFiles"
    | "toggleSelectFile"
    | "searchType"
    | "setSnippetFile"
    | "formatSize"
    | "openMetadataEditor"
    | "isIndexing"
    | "handleSingleReindex"
    | "setParseWarningFile"
    | "setIsParseWarningOpen"
    | "openEditCategory"
    | "handleDeleteFile"
    | "currentPage"
    | "setCurrentPage"
    | "pageSize"
    | "setPageSize"
    | "totalPages"
    | "totalFiles"
  > & { canDeleteKnowledge?: boolean };
}

function MetricsCell({ file }: { file: KnowledgeFile }) {
  const line = getKnowledgeMetricsLine(file.metrics);
  if (line) {
    const year = file.metrics?.impactFactorYear;
    return (
      <span className="text-xs inline-flex items-center gap-1 font-medium text-foreground/85">
        <span>{line}</span>
        {year != null && file.metrics?.impactFactor != null ? (
          <span
            className="text-[10px] leading-none text-muted-foreground border rounded px-1 py-0.5"
            title={`IF 数据年份 ${year}`}
          >
            {year}
          </span>
        ) : null}
      </span>
    );
  }
  const hint = file.bib?.issn || file.bib?.eissn
    ? "已有 ISSN：在 Admin 上传课题组 Excel/CSV 即可显示 IF"
    : file.bib?.doi || file.bib?.journal
      ? "可上传 Excel 按刊名匹配；或运行 OpenAlex 补 ISSN"
      : "待书目补全 DOI/期刊；被引与 2yr 均值可自动 enrichment";
  return (
    <span className="text-xs text-muted-foreground" title={hint}>
      —
    </span>
  );
}

function FileRowCard({
  file,
  kb,
  openFile,
  onReindex,
}: {
  file: KnowledgeFile;
  kb: KnowledgeFileTableProps["kb"];
  openFile: (file: KnowledgeFile) => void;
  onReindex: (fileName: string, options: ReindexRequest) => void;
}) {
  const selected = !!kb.selectedFiles.find((f) => f.name === file.name);

  return (
    <div
      className={`flex flex-col p-4 hover:bg-muted/30 transition-colors group relative ${
        selected ? "bg-muted/40" : ""
      }`}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          checked={selected}
          onCheckedChange={() => kb.toggleSelectFile(file)}
          className="mt-1 data-[state=checked]:bg-primary"
        />
        <div onClick={() => openFile(file)} className="flex flex-col flex-1 min-w-0 cursor-pointer">
          <div className="flex items-center min-w-0">
            <div className="p-2 rounded-lg border border-border/70 bg-muted/30 mr-3 shrink-0">
              <FileText className="h-4 w-4 text-foreground/80" />
            </div>
            <KnowledgeBibSummary file={file} />
          </div>
          <div className="flex items-center gap-2 mt-2 pl-10 flex-wrap">
            <span className="inline-flex items-center rounded border border-border/70 bg-muted/30 px-1.5 py-0.5 text-[11px] text-muted-foreground">
              <Tag className="mr-1 h-3 w-3" />
              {file.category}
            </span>
            <Badge variant="outline" className="text-[11px] py-0 px-1.5">
              {getDocumentTypeLabel(file.documentType || "paper")}
            </Badge>
            <KnowledgeIndexBadge file={file} />
            <span className="flex items-center text-[11px] text-muted-foreground">
              <Database className="mr-1 h-3 w-3" />
              {file.chunkCount} 块 · {kb.formatSize(file.size)}
            </span>
          </div>
          {file._snippets && file._snippets.length > 0 && (
            <div className="mt-2 space-y-1.5 pl-10">
              {file._snippets.map((s, i) => (
                <p
                  key={i}
                  className="text-xs text-muted-foreground line-clamp-2 italic border-l-2 border-border pl-2.5 py-0.5"
                >
                  {s}
                </p>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <KnowledgeFileRowActions
            file={file}
            isIndexing={kb.isIndexing}
            canDelete={kb.canDeleteKnowledge}
            onReindex={onReindex}
            onEditMetadata={kb.openMetadataEditor}
            onEditCategory={kb.openEditCategory}
            onDelete={kb.handleDeleteFile}
            onShowParseWarning={(target) => {
              kb.setParseWarningFile(target);
              kb.setIsParseWarningOpen(true);
            }}
          />
        </div>
      </div>
    </div>
  );
}

function FileTableDesktop({
  file,
  kb,
  openFile,
  onReindex,
}: {
  file: KnowledgeFile;
  kb: KnowledgeFileTableProps["kb"];
  openFile: (file: KnowledgeFile) => void;
  onReindex: (fileName: string, options: ReindexRequest) => void;
}) {
  const title = getKnowledgeDisplayTitle(file);
  const author = getKnowledgeAuthorLine(file);
  const cleanJournal = getKnowledgeCleanJournal(file.bib?.journal);
  const volLine = getKnowledgeVolumeIssueLine(file.bib);
  const doiUrl = normalizeKnowledgeDoiUrl(file.bib?.doi);
  const doiLabel = file.bib?.doi?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  const pdfReady = canOpenKnowledgePdf(file);
  const selected = !!kb.selectedFiles.find((f) => f.name === file.name);
  const stem = file.name.replace(/\.pdf$/i, "");
  const showRawFilename = title !== stem;

  return (
    <tr className={`border-b border-border/60 hover:bg-muted/25 transition-colors group ${selected ? "bg-muted/35" : ""}`}>
      <td className="py-3 pl-4 pr-2 w-9 align-top pt-3.5">
        <Checkbox
          checked={selected}
          onCheckedChange={() => kb.toggleSelectFile(file)}
          className="data-[state=checked]:bg-primary"
        />
      </td>
      <td className="py-3 px-3 min-w-[380px] align-top">
        <button
          type="button"
          onClick={() => openFile(file)}
          className="text-left w-full group/title space-y-1"
        >
          <p
            className="font-medium text-sm leading-snug text-foreground line-clamp-2 group-hover/title:text-primary transition-colors"
            title={title}
          >
            {title}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center rounded border border-border/70 bg-muted/30 px-1.5 py-0 text-[11px] text-foreground/80">
              {file.category}
            </span>
            {author && <span className="truncate max-w-[260px] font-medium text-foreground/75">{author}</span>}
            {file.bibEdited && (
              <Badge variant="outline" className="text-[10px] py-0 px-1.5 border-amber-300 bg-amber-50 text-amber-700">
                已校正
              </Badge>
            )}
            {showRawFilename && (
              <span className="text-[11px] text-muted-foreground/75 truncate max-w-[300px]" title={file.name}>
                {file.name}
              </span>
            )}
          </div>
          {file._snippets && file._snippets.length > 0 && (
            <div className="mt-1.5 space-y-1">
              {file._snippets.slice(0, 2).map((s, i) => (
                <p
                  key={i}
                  className="text-xs text-muted-foreground line-clamp-2 border-l-2 border-border pl-2 py-0.5"
                >
                  {s}
                </p>
              ))}
            </div>
          )}
        </button>
      </td>
      <td className="py-3 px-3 min-w-[200px] max-w-[280px] align-top">
        <div className="space-y-1">
          <p className="text-xs font-medium text-foreground/85 line-clamp-2 leading-snug" title={cleanJournal ?? undefined}>
            {cleanJournal || "—"}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
            {volLine && <span>{volLine}</span>}
            {doiUrl && doiLabel && (
              <a
                href={doiUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-foreground hover:underline truncate max-w-[210px]"
                onClick={(e) => e.stopPropagation()}
                title={doiLabel}
              >
                <span>{doiLabel.length > 30 ? `${doiLabel.slice(0, 28)}…` : doiLabel}</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" />
              </a>
            )}
          </div>
        </div>
      </td>
      <td className="py-3 px-2 text-xs text-center w-16 whitespace-nowrap align-top pt-3.5 tabular-nums text-foreground/85">
        {file.bib?.year ?? "—"}
      </td>
      <td className="py-3 px-3 w-[140px] align-top pt-3.5">
        <MetricsCell file={file} />
      </td>
      <td className="py-3 px-3 w-[145px] align-top pt-3">
        <div className="flex flex-col items-start gap-1">
          <KnowledgeIndexBadge file={file} />
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {file.chunkCount} 块{file.size > 0 ? ` · ${kb.formatSize(file.size)}` : ""}
          </span>
        </div>
      </td>
      <td className="py-3 pl-2 pr-4 w-[148px] align-top pt-2.5">
        <div className="flex items-center justify-end gap-1">
          {pdfReady && (
            <Link
              href={`/reader?file=${encodeURIComponent(file.name)}`}
              className="inline-flex h-7 shrink-0 items-center rounded-md px-2 text-xs font-medium whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              title="打开阅读器与 AI 精读"
            >
              <BookOpen className="mr-1 h-3.5 w-3.5 shrink-0" />
              阅读
            </Link>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            title="编辑书目信息"
            onClick={() => kb.openMetadataEditor(file)}
          >
            <Edit3 className="h-3.5 w-3.5" />
          </Button>
          <KnowledgeFileRowActions
            file={file}
            isIndexing={kb.isIndexing}
            canDelete={kb.canDeleteKnowledge}
            onReindex={onReindex}
            onEditMetadata={kb.openMetadataEditor}
            onEditCategory={kb.openEditCategory}
            onDelete={kb.handleDeleteFile}
            onShowParseWarning={(target) => {
              kb.setParseWarningFile(target);
              kb.setIsParseWarningOpen(true);
            }}
          />
        </div>
      </td>
    </tr>
  );
}

export function KnowledgeFileTable({ router, kb }: KnowledgeFileTableProps) {
  const [jumpInput, setJumpInput] = useState("");

  const onReindex = (fileName: string, options: ReindexRequest) => {
    kb.handleSingleReindex(fileName, options);
  };

  const openFile = (file: KnowledgeFile) => {
    if (kb.searchType === "semantic" && file._snippets?.length) {
      kb.setSnippetFile(file);
    } else {
      router.push(`/reader?file=${encodeURIComponent(file.name)}`);
    }
  };

  const handleJumpPage = () => {
    const target = parseInt(jumpInput, 10);
    if (!Number.isFinite(target)) return;
    const clamped = Math.max(1, Math.min(kb.totalPages || 1, target));
    kb.setCurrentPage(clamped);
    setJumpInput("");
  };

  return (
    <Card className="border-border/70 bg-white shadow-2xs overflow-hidden">
      <CardContent className="p-0">
        {kb.isLoading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
          </div>
        ) : kb.files.length > 0 ? (
          <>
            <div className="lg:hidden divide-y divide-border/60">
              {kb.files.map((file) => (
                <FileRowCard
                  key={file.name}
                  file={file}
                  kb={kb}
                  openFile={openFile}
                  onReindex={onReindex}
                />
              ))}
            </div>

            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border/70 bg-muted/30 text-xs text-muted-foreground">
                    <th className="py-2.5 pl-4 pr-2 w-9" />
                    <th className="py-2.5 px-3 text-left font-medium">文献标题 / 分类与作者</th>
                    <th className="py-2.5 px-3 text-left font-medium">来源期刊 / 卷期与 DOI</th>
                    <th className="py-2.5 px-2 text-center font-medium w-14">年份</th>
                    <th className="py-2.5 px-3 text-left font-medium w-[130px]">期刊指标 / 被引</th>
                    <th className="py-2.5 px-3 text-left font-medium w-[140px]">索引状态 / 规模</th>
                    <th className="py-2.5 pl-2 pr-4 text-right font-medium w-[148px]">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {kb.files.map((file) => (
                    <FileTableDesktop
                      key={file.name}
                      file={file}
                      kb={kb}
                      openFile={openFile}
                      onReindex={onReindex}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            {kb.totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-border/70 bg-muted/15">
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>
                    第 <strong className="font-medium text-foreground">{kb.currentPage}</strong> / {kb.totalPages} 页
                    （共 {kb.totalFiles} 篇）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span>每页</span>
                    <Select
                      value={String(kb.pageSize)}
                      onValueChange={(v) => {
                        if (!v) return;
                        kb.setPageSize(Number(v));
                        kb.setCurrentPage(1);
                      }}
                    >
                      <SelectTrigger className="h-7 w-[78px] text-xs bg-white">
                        <SelectValue>{kb.pageSize} 条</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="10">10 条</SelectItem>
                        <SelectItem value="15">15 条</SelectItem>
                        <SelectItem value="25">25 条</SelectItem>
                        <SelectItem value="50">50 条</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="hidden sm:flex items-center gap-1.5 mr-1">
                    <span className="text-xs text-muted-foreground">跳至</span>
                    <Input
                      type="number"
                      min={1}
                      max={kb.totalPages}
                      placeholder="页码"
                      value={jumpInput}
                      onChange={(e) => setJumpInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleJumpPage();
                      }}
                      className="h-7 w-16 text-xs text-center bg-white px-1.5"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs bg-white"
                      onClick={handleJumpPage}
                      disabled={!jumpInput.trim()}
                    >
                      跳转
                    </Button>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs bg-white"
                    onClick={() => kb.setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={kb.currentPage === 1}
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" /> 上一页
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs bg-white"
                    onClick={() => kb.setCurrentPage((p) => Math.min(kb.totalPages, p + 1))}
                    disabled={kb.currentPage === kb.totalPages}
                  >
                    下一页 <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
            <AlertCircle className="h-10 w-10 mb-3 opacity-20" />
            <p className="text-base font-medium text-foreground/80">未找到匹配的文献</p>
            <p className="text-xs mt-1">尝试调整搜索词、分类或书目筛选条件</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
