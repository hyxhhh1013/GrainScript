"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, FileText, Sparkles, Database, CheckSquare, Square, Filter, ChevronDown, X } from "lucide-react";
import type { UseKnowledgeListReturn } from "@/hooks/use-knowledge-list";

interface KnowledgeSearchFiltersProps {
  kb: Pick<
    UseKnowledgeListReturn,
    | "searchQuery"
    | "setSearchQuery"
    | "searchType"
    | "setSearchType"
    | "totalFiles"
    | "categories"
    | "selectedCategory"
    | "setSelectedCategory"
    | "selectedFiles"
    | "files"
    | "selectAllPages"
    | "toggleSelectAll"
    | "selectAllAcrossPages"
    | "totalPages"
    | "bibFiltersOpen"
    | "toggleBibFilters"
    | "bibFiltersActive"
  >;
}

export function KnowledgeSearchFilters({ kb }: KnowledgeSearchFiltersProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-col xl:flex-row xl:flex-wrap gap-3 items-stretch xl:items-center justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={
                kb.searchType === "semantic"
                  ? "输入研究问题或关键句，检索全文与摘要片段…"
                  : "按标题、作者、文件名或分类搜索…"
              }
              className="pl-9 pr-8 h-9 bg-white border-border/80"
              value={kb.searchQuery}
              onChange={(e) => kb.setSearchQuery(e.target.value)}
            />
            {kb.searchQuery && (
              <button
                type="button"
                onClick={() => kb.setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                title="清空搜索词"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Segmented search mode switcher */}
          <div className="inline-flex h-9 items-center rounded-lg border border-border/80 bg-muted/40 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => kb.setSearchType("name")}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-all ${
                kb.searchType === "name"
                  ? "border-border/70 bg-white text-foreground shadow-2xs"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              题录 / 文件名
            </button>
            <button
              type="button"
              onClick={() => kb.setSearchType("semantic")}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-all ${
                kb.searchType === "semantic"
                  ? "border-border/70 bg-white text-foreground shadow-2xs"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              全文语义
            </button>
          </div>

          {kb.searchType === "name" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={`h-9 gap-1.5 shrink-0 bg-white border-border/80 text-xs ${
                kb.bibFiltersActive ? "border-primary/40 text-foreground" : ""
              }`}
              onClick={kb.toggleBibFilters}
            >
              <Filter className="h-3.5 w-3.5" />
              书目筛选
              {kb.bibFiltersActive && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted font-medium text-foreground">
                  已启用
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 opacity-60 transition-transform ${kb.bibFiltersOpen ? "rotate-180" : ""}`}
              />
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between xl:justify-end gap-2 text-xs text-muted-foreground whitespace-nowrap shrink-0">
          {kb.selectAllPages ? (
            <Button variant="ghost" size="sm" className="text-xs h-8 gap-1.5" onClick={kb.toggleSelectAll}>
              <CheckSquare className="h-3.5 w-3.5" /> 取消全选（{kb.totalFiles} 篇）
            </Button>
          ) : (
            <>
              <Button variant="ghost" size="sm" className="text-xs h-8 gap-1.5" onClick={kb.toggleSelectAll}>
                {kb.selectedFiles.length === kb.files.length && kb.files.length > 0 ? (
                  <>
                    <CheckSquare className="h-3.5 w-3.5" /> 取消全选
                  </>
                ) : (
                  <>
                    <Square className="h-3.5 w-3.5" /> 全选本页
                  </>
                )}
              </Button>
              {kb.totalPages > 1 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-8 gap-1.5 text-muted-foreground"
                  onClick={kb.selectAllAcrossPages}
                >
                  <Square className="h-3 w-3" /> 全选所有 {kb.totalFiles} 篇
                </Button>
              )}
            </>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-white px-2.5 py-1.5 font-medium text-foreground/85">
            <Database className="h-3.5 w-3.5 text-muted-foreground" />
            共 {kb.totalFiles} 篇文献
          </span>
        </div>
      </div>

      {/* 移动端/平板端横向分类条（桌面端 lg+ 由左侧常驻分类栏承载） */}
      <div className="flex lg:hidden items-center overflow-x-auto gap-1.5 pb-1">
        {kb.categories.map((cat) => {
          const active = kb.selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => kb.setSelectedCategory(cat)}
              className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "border-border/80 bg-white text-foreground shadow-2xs"
                  : "border-transparent bg-muted/40 text-muted-foreground hover:text-foreground"
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>
    </div>
  );
}
