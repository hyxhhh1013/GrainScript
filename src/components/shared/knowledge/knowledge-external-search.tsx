"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Copy, Database, ExternalLink, Loader2, Search, BookMarked } from "lucide-react";
import type { ExternalLiteratureHit } from "@/contracts/literature";
import { formatExternalLiteratureHit } from "@/lib/external-literature-format";
import { cn } from "@/lib/utils";
import {
  importExternalReference,
  ingestExternalToKnowledge,
  searchLiterature,
} from "@/services/external-literature";
import { listProjects, type ProjectListItem } from "@/services/project";

const SOURCE_LABELS: Record<ExternalLiteratureHit["source"], string> = {
  openalex: "OpenAlex",
  "semantic-scholar": "S2",
  crossref: "CrossRef",
  pubmed: "PubMed",
};

function HitCard({
  hit,
  projectId,
  directionSlug,
  category,
  onImported,
}: {
  hit: ExternalLiteratureHit;
  projectId: string;
  directionSlug?: string;
  /** 知识库目标分类；空则服务端自动推断 */
  category?: string;
  onImported: (message: string, kind?: "reference" | "corpus" | "knowledge") => void;
}) {
  const [importingRef, setImportingRef] = useState(false);
  const [importingKb, setImportingKb] = useState(false);
  const citation = formatExternalLiteratureHit(hit);
  const link = hit.doi ? `https://doi.org/${hit.doi}` : hit.url;
  const busy = importingRef || importingKb;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(citation);
    onImported("已复制 GB/T 引用");
  };

  const handleImportRef = async () => {
    if (directionSlug) {
      setImportingRef(true);
      try {
        const { importExternalToCorpus } = await import("@/services/direction-literature");
        await importExternalToCorpus(directionSlug, hit, "supporting");
        onImported("已加入方向文献 corpus", "corpus");
      } catch (e) {
        onImported(e instanceof Error ? e.message : "导入失败");
      } finally {
        setImportingRef(false);
      }
      return;
    }
    if (!projectId) {
      onImported("请先选择项目");
      return;
    }
    setImportingRef(true);
    try {
      await importExternalReference(projectId, hit);
      onImported("已加入项目参考文献（并尝试同步知识库）", "reference");
    } catch (e) {
      onImported(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImportingRef(false);
    }
  };

  const handleIngestKnowledge = async () => {
    setImportingKb(true);
    try {
      const res = await ingestExternalToKnowledge({
        hit,
        category: category?.trim() || undefined,
        directionSlug: directionSlug || undefined,
      });
      onImported(res.message, "knowledge");
    } catch (e) {
      onImported(e instanceof Error ? e.message : "加入知识库失败");
    } finally {
      setImportingKb(false);
    }
  };

  const authorLine = hit.authors.slice(0, 4).join(", ") + (hit.authors.length > 4 ? " 等" : "");

  return (
    <Card className="border-border/70 bg-white shadow-2xs">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-base font-medium leading-snug">{hit.title}</CardTitle>
          <div className="flex flex-wrap gap-1 shrink-0">
            <Badge variant="secondary">{SOURCE_LABELS[hit.source]}</Badge>
            {hit.isOpenAccess && <Badge className="bg-emerald-600">OA</Badge>}
            {hit.citedByCount != null && (
              <Badge variant="outline">被引 {hit.citedByCount}</Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {authorLine && <p className="text-muted-foreground">{authorLine}</p>}
        <p className="text-muted-foreground">
          {[hit.journal, hit.year].filter(Boolean).join(" · ")}
          {hit.volume ? ` · ${hit.volume}${hit.issue ? `(${hit.issue})` : ""}` : ""}
          {hit.pages ? `:${hit.pages}` : ""}
        </p>
        {hit.abstract && (
          <p className="line-clamp-3 text-muted-foreground/90">{hit.abstract}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-1.5 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
            >
              <ExternalLink className="mr-1 h-3.5 w-3.5" />
              查看
            </a>
          )}
          <Button variant="outline" size="sm" onClick={() => void handleCopy()} disabled={busy}>
            <Copy className="mr-1 h-3.5 w-3.5" />
            复制 GB/T
          </Button>
          {!directionSlug && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void handleIngestKnowledge()}
              title="有 OA 则下载 PDF 并增量索引；仅摘要则摘要入库；否则仅书目占位"
            >
              {importingKb ? (
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Database className="mr-1 h-3.5 w-3.5" />
              )}
              加入知识库
            </Button>
          )}
          <Button
            size="sm"
            disabled={busy || (!directionSlug && !projectId)}
            onClick={() => void handleImportRef()}
          >
            {importingRef ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <BookMarked className="mr-1 h-3.5 w-3.5" />
            )}
            {directionSlug ? "加入 corpus" : "加入参考文献"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function KnowledgeExternalSearch({
  fixedProjectId,
  directionSlug,
  compact = false,
  categories,
  onReferenceImported,
  onCorpusImported,
  onKnowledgeIngested,
}: {
  /** 工作台内嵌：锁定当前项目，隐藏项目下拉 */
  fixedProjectId?: string;
  /** Direction 资产盘点：加入文献 corpus */
  directionSlug?: string;
  compact?: boolean;
  /** 知识库页传入分类列表（不含「全部」） */
  categories?: string[];
  onReferenceImported?: () => void;
  onCorpusImported?: () => void;
  onKnowledgeIngested?: () => void;
} = {}) {
  const searchParams = useSearchParams();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [hits, setHits] = useState<ExternalLiteratureHit[]>([]);
  const [searched, setSearched] = useState(false);
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [projectId, setProjectId] = useState(fixedProjectId ?? "");
  const [category, setCategory] = useState<string>("");
  const [toast, setToast] = useState<string | null>(null);

  const categoryOptions = (categories ?? []).filter((c) => c && c !== "全部");

  useEffect(() => {
    if (directionSlug || fixedProjectId) {
      if (fixedProjectId) setProjectId(fixedProjectId);
      return;
    }
    void listProjects().then((list) => {
      setProjects(list);
      const fromUrl = searchParams.get("projectId");
      if (fromUrl && list.some((p) => p.id === fromUrl)) {
        setProjectId(fromUrl);
      } else if (list.length > 0) {
        setProjectId(list[0].id);
      }
    });
  }, [searchParams, fixedProjectId, directionSlug]);

  const showToast = useCallback(
    (message: string, kind?: "reference" | "corpus" | "knowledge") => {
      setToast(message);
      window.setTimeout(() => setToast(null), 4500);
      if (kind === "corpus") onCorpusImported?.();
      else if (kind === "reference") onReferenceImported?.();
      else if (kind === "knowledge") onKnowledgeIngested?.();
    },
    [onReferenceImported, onCorpusImported, onKnowledgeIngested],
  );

  const handleSearch = async () => {
    const q = query.trim();
    if (q.length < 2) {
      showToast("检索词至少 2 个字符");
      return;
    }
    setLoading(true);
    setSearched(true);
    try {
      const res = await searchLiterature(q, 12);
      setHits(res.hits);
    } catch (e) {
      setHits([]);
      showToast(e instanceof Error ? e.message : "检索失败");
    } finally {
      setLoading(false);
    }
  };

  const selectedProjectTitle =
    projects.find((p) => p.id === projectId)?.title ?? (projects.length === 0 ? "暂无项目" : "选择目标项目");
  const selectedCategoryLabel = !category ? "自动分类" : category;

  return (
    <div className="space-y-4">
      <div className={cn("rounded-xl border border-border/70 bg-white p-4 shadow-2xs space-y-3", compact && "p-3")}>
        <div className={cn("flex flex-col gap-3", !compact && "lg:flex-row lg:items-center")}>
          <div className="relative flex-1 flex gap-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              className={cn("pl-9 bg-muted/20", compact ? "h-8 text-xs" : "h-9")}
              placeholder="输入英文/中文关键词或 DOI（如 10.1016/j.soilbio.2020.108123）…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSearch();
              }}
            />
            <Button size={compact ? "sm" : "default"} className={cn(!compact && "h-9 px-4")} onClick={() => void handleSearch()} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "检索文献"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!directionSlug && categoryOptions.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground whitespace-nowrap">入库分类</span>
                <Select
                  value={category || "__auto__"}
                  onValueChange={(value) => {
                    if (!value || value === "__auto__") setCategory("");
                    else setCategory(value);
                  }}
                >
                  <SelectTrigger className="h-9 w-[130px] text-xs bg-muted/20">
                    <SelectValue placeholder="入库分类">{selectedCategoryLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__auto__">自动分类</SelectItem>
                    {categoryOptions.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {!fixedProjectId && !directionSlug && (
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground whitespace-nowrap">关联项目</span>
                <Select
                  value={projectId}
                  onValueChange={(value) => {
                    if (value) setProjectId(value);
                  }}
                >
                  <SelectTrigger className="h-9 w-[230px] text-xs bg-muted/20">
                    <SelectValue placeholder="选择目标项目">
                      <span className="truncate">{selectedProjectTitle}</span>
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </div>

        {!compact && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-foreground border-t border-border/50">
            <span>
              聚合 <strong className="font-medium text-foreground/80">OpenAlex · Semantic Scholar · CrossRef · PubMed</strong> 四大学术源
            </span>
            <span>
              「加入知识库」优先下载 OA 全文 PDF 并自动索引；无 OA 时入库摘要或书目占位
            </span>
          </div>
        )}
      </div>

      {!fixedProjectId && !directionSlug && projects.length === 0 && (
        <p className="text-sm text-amber-700">
          未创建项目时仍可「加入知识库」；「加入参考文献」需要先有项目。
        </p>
      )}

      {toast && (
        <div className="rounded-lg border border-border/70 bg-white px-3.5 py-2 text-xs font-medium text-foreground shadow-2xs">
          {toast}
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-12 justify-center rounded-xl border border-border/70 bg-white">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在聚合检索四大文献源…
        </div>
      )}

      {!loading && !searched && !compact && (
        <div className="rounded-xl border border-dashed border-border/80 bg-white/70 px-6 py-12 text-center space-y-3">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-muted/60 text-muted-foreground">
            <Search className="h-4 w-4" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">输入关键词或 DOI 检索全球学术文献</p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              支持一键将开放获取（OA）论文下载至实验室本地知识库，或直接关联到右侧选中的写作项目参考文献列表。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <span className="text-xs text-muted-foreground">常用检索示例：</span>
            {["biochar catalytic pyrolysis HZSM-5", "controlled release fertilizer coating", "tea polyphenols aroma"].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setQuery(sample);
                }}
                className="rounded-md border border-border/70 bg-white px-2.5 py-1 text-xs text-muted-foreground hover:border-border hover:text-foreground transition-colors"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      )}

      {!loading && searched && hits.length === 0 && (
        <p className="text-sm text-muted-foreground py-12 text-center rounded-xl border border-border/70 bg-white">
          未找到匹配文献，可换英文关键词或完整 DOI 重试。
        </p>
      )}

      {!loading && hits.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">共 {hits.length} 条（已按 DOI/标题去重）</p>
          {hits.map((hit) => (
            <HitCard
              key={hit.id}
              hit={hit}
              projectId={projectId}
              directionSlug={directionSlug}
              category={category}
              onImported={showToast}
            />
          ))}
        </div>
      )}
    </div>
  );
}
