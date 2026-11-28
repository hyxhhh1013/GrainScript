"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Filter, X } from "lucide-react";
import type { UseKnowledgeListReturn } from "@/hooks/use-knowledge-list";

const INDEX_STATUS_LABELS: Record<string, string> = {
  all: "全部索引状态",
  ready: "已索引 / 已校正",
  partial: "书目待补 / 无文本层",
  unindexed: "未索引",
};

const DOI_FILTER_LABELS: Record<string, string> = {
  all: "全部 DOI",
  has: "有 DOI",
  missing: "无 DOI",
};

interface KnowledgeBibFiltersProps {
  kb: Pick<
    UseKnowledgeListReturn,
    | "journalFilter"
    | "setJournalFilter"
    | "indexStatusFilter"
    | "setIndexStatusFilter"
    | "doiFilter"
    | "setDoiFilter"
    | "bibFiltersOpen"
    | "toggleBibFilters"
    | "bibFiltersActive"
    | "searchType"
  >;
}

export function KnowledgeBibFilters({ kb }: KnowledgeBibFiltersProps) {
  if (kb.searchType === "semantic") {
    return null;
  }

  if (!kb.bibFiltersOpen) {
    return null;
  }

  const clearAll = () => {
    kb.setJournalFilter("");
    kb.setIndexStatusFilter("all");
    kb.setDoiFilter("all");
  };

  return (
    <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center p-3.5 rounded-xl border border-border/70 bg-white shadow-2xs">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground shrink-0">
        <Filter className="h-3.5 w-3.5" />
        书目筛选
      </div>
      <div className="flex flex-1 flex-wrap items-center gap-2.5">
        <Input
          placeholder="按期刊名筛选，如 Bioresource Technology…"
          className="h-8 text-xs sm:max-w-[260px] bg-muted/20"
          value={kb.journalFilter}
          onChange={(e) => kb.setJournalFilter(e.target.value)}
        />
        <Select
          value={kb.indexStatusFilter}
          onValueChange={(v) => v && kb.setIndexStatusFilter(v as typeof kb.indexStatusFilter)}
        >
          <SelectTrigger className="h-8 w-full sm:w-[175px] text-xs bg-muted/20">
            <SelectValue placeholder="索引状态">
              {INDEX_STATUS_LABELS[kb.indexStatusFilter] ?? "全部索引状态"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部索引状态</SelectItem>
            <SelectItem value="ready">已索引 / 已校正</SelectItem>
            <SelectItem value="partial">书目待补 / 无文本层</SelectItem>
            <SelectItem value="unindexed">未索引</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={kb.doiFilter}
          onValueChange={(v) => v && kb.setDoiFilter(v as typeof kb.doiFilter)}
        >
          <SelectTrigger className="h-8 w-full sm:w-[130px] text-xs bg-muted/20">
            <SelectValue placeholder="DOI 状态">
              {DOI_FILTER_LABELS[kb.doiFilter] ?? "全部 DOI"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部 DOI</SelectItem>
            <SelectItem value="has">有 DOI</SelectItem>
            <SelectItem value="missing">无 DOI</SelectItem>
          </SelectContent>
        </Select>
        {kb.bibFiltersActive && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={clearAll}
          >
            <X className="mr-1 h-3.5 w-3.5" />
            清空条件
          </Button>
        )}
      </div>
    </div>
  );
}
