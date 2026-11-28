"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Database, Upload, Globe, BookOpen } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { useAuth } from "@/lib/auth-context";
import { useI18n } from "@/lib/i18n";
import { useKnowledgeList } from "@/hooks/use-knowledge-list";
import { KnowledgeReindexProgress } from "@/components/shared/knowledge/knowledge-reindex-progress";
import { KnowledgeReindexMenu } from "@/components/shared/knowledge/knowledge-reindex-menu";
import { KnowledgeBatchToolbar } from "@/components/shared/knowledge/knowledge-batch-toolbar";
import { KnowledgeSearchFilters } from "@/components/shared/knowledge/knowledge-search-filters";
import { KnowledgeBibFilters } from "@/components/shared/knowledge/knowledge-bib-filters";
import { KnowledgeFileTable } from "@/components/shared/knowledge/knowledge-file-table";
import { KnowledgePageDialogs } from "@/components/shared/knowledge/knowledge-page-dialogs";
import { KnowledgeExternalSearch } from "@/components/shared/knowledge/knowledge-external-search";
import { KnowledgeBibliographyImportDialog } from "@/components/shared/knowledge/knowledge-bibliography-import-dialog";

export default function KnowledgePageClient() {
  const router = useRouter();
  const kb = useKnowledgeList();
  const { user } = useAuth();
  const { t } = useI18n();
  const canDeleteKnowledge = user?.role === "admin";
  const [mainTab, setMainTab] = useState<"local" | "external">("local");
  const [isBibImportOpen, setIsBibImportOpen] = useState(false);

  return (
    <>
      <PageHeader
        title={t.knowledge.title}
        subtitle={t.knowledge.subtitle}
        icon={Database}
        className="mb-5"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex h-9 items-center rounded-lg border border-border/80 bg-muted/40 p-0.5 mr-1">
              <button
                type="button"
                onClick={() => setMainTab("local")}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-medium transition-all ${
                  mainTab === "local"
                    ? "border-border/70 bg-white text-foreground shadow-2xs"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <Database className="h-3.5 w-3.5" />
                {t.knowledge.localTab}
              </button>
              <button
                type="button"
                onClick={() => setMainTab("external")}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-medium transition-all ${
                  mainTab === "external"
                    ? "border-border/70 bg-white text-foreground shadow-2xs"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                {t.knowledge.externalTab}
              </button>
            </div>

            {mainTab === "local" && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 border-border/80 bg-white"
                  onClick={() => setIsBibImportOpen(true)}
                >
                  <BookOpen className="mr-1.5 h-3.5 w-3.5" /> 导入书目
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 border-border/80 bg-white"
                  onClick={() => kb.setIsUploadOpen(true)}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" /> 上传文献
                </Button>
                <KnowledgeReindexMenu
                  isIndexing={kb.isIndexing}
                  onRun={kb.handleIndexJob}
                />
              </>
            )}
          </div>
        }
      />

      <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as "local" | "external")} className="space-y-4">
        <TabsList className="sr-only">
          <TabsTrigger value="local">本地库</TabsTrigger>
          <TabsTrigger value="external">外部检索</TabsTrigger>
        </TabsList>

        <TabsContent value="local" className="mt-0">
          <div className="flex flex-col lg:flex-row lg:items-start gap-5">
            {/* 左侧常驻文献分类栏（lg+ 桌面端显示） */}
            <aside className="hidden lg:flex lg:w-52 shrink-0 flex-col rounded-xl border border-border/70 bg-white p-3 shadow-2xs sticky top-20">
              <div className="px-2 pb-2 mb-1.5 border-b border-border/60 flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">文献分类目录</span>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {kb.categories.length} 类
                </span>
              </div>
              <nav className="space-y-1 max-h-[calc(100vh-14rem)] overflow-y-auto pr-0.5">
                {kb.categories.map((cat) => {
                  const active = kb.selectedCategory === cat;
                  const count = kb.categoryCounts?.[cat] ?? (active ? kb.totalFiles : undefined);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => kb.setSelectedCategory(cat)}
                      className={`w-full flex items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-all ${
                        active
                          ? "border-border/80 bg-muted/50 font-semibold text-foreground shadow-2xs"
                          : "border-transparent text-muted-foreground hover:bg-muted/30 hover:text-foreground"
                      }`}
                    >
                      <span className="truncate">{cat}</span>
                      {count != null && (
                        <span
                          className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] tabular-nums ${
                            active
                              ? "bg-white border border-border/70 font-medium text-foreground"
                              : "text-muted-foreground/80"
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </aside>

            {/* 右侧文献列表主工作区 */}
            <div className="flex-1 min-w-0 space-y-3">
              <KnowledgeReindexProgress
                isIndexing={kb.isIndexing}
                panelOpen={kb.indexPanelOpen}
                indexProgress={kb.indexProgress}
                onCancel={kb.handleCancelReindex}
                onDismiss={kb.dismissIndexProgress}
              />
              <KnowledgeBatchToolbar {...kb} canDeleteKnowledge={canDeleteKnowledge} />
              <KnowledgeSearchFilters kb={kb} />
              <KnowledgeBibFilters kb={kb} />
              <KnowledgeFileTable router={router} kb={{ ...kb, canDeleteKnowledge }} />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="external" className="mt-0">
          <KnowledgeExternalSearch
            categories={kb.categoryOptions}
            onKnowledgeIngested={() => void kb.fetchFiles()}
          />
        </TabsContent>
      </Tabs>

      <KnowledgePageDialogs router={router} kb={kb} />
      <KnowledgeBibliographyImportDialog
        open={isBibImportOpen}
        onOpenChange={setIsBibImportOpen}
        categories={kb.categories}
        onImported={() => void kb.fetchFiles()}
      />
    </>
  );
}
