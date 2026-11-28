import { useCallback } from "react";
import { toast } from "sonner";
import { mergeEditorIntoProject, getTemplateSectionContent } from "@/lib/export-content";
import { getRenderableSections } from "@/lib/template-sections";
import type { ProjectData } from "@/contracts/project";
import { toCitedOnlyManuscript } from "@/lib/reference-reorder";
import { assessExportReadiness } from "@/lib/export-readiness";
import { fetchExportReadiness } from "@/services/export-readiness";

/** Markdown 导出：合并编辑器当前内容后生成 .md 文件 */
export function useMarkdownExport(
  project: ProjectData,
  activeSection: string,
  editingContent: string,
) {
  return useCallback(async () => {
    const toastId = toast.loading("正在检查引用并生成 Markdown…");
    const merged = mergeEditorIntoProject(project, activeSection, editingContent);

    const readiness = assessExportReadiness(merged);
    if (!readiness.ok) {
      toast.error(readiness.gate.hint || "引用编号未通过硬检，暂不可导出 Markdown", {
        id: toastId,
        duration: 8000,
      });
      return;
    }

    try {
      const full = await fetchExportReadiness(merged);
      if (!full.ok) {
        toast.error(
          full.warnings[0]
          || full.gate.hint
          || "引用未通过归属检查，暂不可导出 Markdown",
          { id: toastId, duration: 8000 },
        );
        return;
      }
      if (full.warnings.length > 0) {
        toast.warning(full.warnings.join("\n"), { duration: 6000 });
      }
    } catch {
      // 网络异常时允许继续导出纯文本 Markdown，仅提醒用户
      toast.warning("无法完成在线引用归属检查，已按本地检查继续导出", { duration: 4000 });
    }

    const { project: p, removed } = toCitedOnlyManuscript(merged);
    if (removed > 0) {
      toast.info(`手稿参考文献已对齐正文，去掉 ${removed} 条未引用（项目文献池未改）`);
    }
    const referencesMd =
      p.references && p.references.length > 0
        ? p.references.map((ref, i) => `[${i + 1}] ${ref}`).join("\n\n")
        : p.template === "gbt7713"
          ? "[1] 国家标准局. GB/T 7713-1987 科学技术报告、学位论文和学术论文的编写格式[S]. 北京: 中国标准出版社, 1987."
          : "[1] National Standard of PRC. GB/T 7713-1987 Presentation of scientific and technical reports, theses and academic papers [S]. Beijing: Standards Press of China, 1987.";

    const refsHeading = p.template === "gbt7713" ? "参考文献" : "References";
    const templateSections = getRenderableSections(p.template || "sci", p.mode, p.sections);
    const bodyMd = templateSections
      .map((def) => {
        const content = getTemplateSectionContent(p.sections, def);
        if (!content.trim()) return "";
        return `## ${def.sectionNumber}. ${def.label}\n${content}`;
      })
      .filter(Boolean)
      .join("\n\n");

    const content = `# ${p.title || "Untitled Research Paper"}

**Authors:** ${p.authors || "Author Name"}

## Abstract
${p.abstract || "No abstract provided."}

${bodyMd || "_（暂无正文章节内容）_"}

## ${refsHeading}
${referencesMd}
`;

    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${p.title || "research_paper"}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("已生成 Markdown 文件并开始下载", { id: toastId });
  }, [project, activeSection, editingContent]);
}
