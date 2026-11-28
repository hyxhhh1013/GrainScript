import type { AppModule, HomeModuleCategory, ModuleIconKey, ModulePlacement } from "@/contracts/modules";
import { isModuleEnabled } from "@/lib/feature-flags";
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  BookOpen,
  Database,
  FileText,
  FlaskConical,
  GraduationCap,
  Layout,
  Play,
  Radar,
  Search,
} from "lucide-react";

/** 唯一真相源：模块 id / 路由 / 开关 / 展示位置 */
export const APP_MODULES: AppModule[] = [
  {
    id: "workbench",
    title: "全能科研工作台",
    description: "集成式论文创作环境，支持数据分析、大纲生成、AI 扩写与实时预览",
    href: "/workbench",
    flag: "WRITING",
    placement: ["home"],
    homeCategory: "core",
    iconKey: "file-text",
    order: 10,
  },
  {
    id: "projects",
    title: "项目管理中心",
    description: "统筹管理多篇综述与研究论文的创作进度，支持多项目切换、阶段归档与双轨格式导出",
    href: "/projects",
    flag: "WRITING",
    placement: ["home"],
    homeCategory: "core",
    iconKey: "layout",
    order: 20,
  },
  {
    id: "directions",
    title: "研究方向规划",
    description: "Socratic 预承诺、8 维度 Rubric 分析、论文路线图与 Direction→Writing 桥接",
    href: "/directions",
    flag: null,
    placement: [],
    homeCategory: "core",
    iconKey: "flask",
    order: 25,
  },
  {
    id: "academic-paper",
    title: "写作 Agent 引导",
    description: "基于八阶段科研护照（PaperPassport），由 AI Agent 协同完成数据分析、配图与分节撰写",
    href: "/academic-paper",
    flag: null,
    placement: ["home"],
    homeCategory: "core",
    iconKey: "graduation-cap",
    order: 12,
  },
  {
    id: "knowledge",
    title: "文献库管理",
    description: "管理私有 PDF 文献库，支持原文阅读、混合语义检索与 AI 划词翻译",
    href: "/knowledge",
    flag: "KNOWLEDGE",
    placement: ["home"],
    homeCategory: "tools",
    iconKey: "database",
    order: 30,
  },
  {
    id: "plagiarism",
    title: "论文质量中心",
    description: "提交前一站式质量检查：多源查重、AI 降重、四维度论文审查",
    href: "/plagiarism",
    flag: "PLAGIARISM",
    placement: ["home"],
    homeCategory: "tools",
    iconKey: "search",
    order: 40,
  },
  {
    id: "plot",
    title: "期刊绘图精修",
    description: "多面板组合、配色预设、显著性标注与 DPI 导出，面向 SCI 与中文核心期刊排版精修",
    href: "/plot",
    requiresProjectId: true,
    flag: "CHART",
    placement: ["home"],
    homeCategory: "tools",
    iconKey: "bar-chart",
    order: 50,
  },
  {
    id: "xrd-lab",
    title: "光谱分析",
    description: "XRD 多谱叠加、寻峰拟合、Scherrer 晶粒尺寸计算与 XPS 分峰精修",
    href: "/plot?category=xrd",
    flag: "XRD",
    placement: ["home"],
    homeCategory: "tools",
    iconKey: "radar",
    order: 55,
  },
  {
    id: "presentation",
    title: "项目演示文档",
    description: "快速了解项目核心功能、技术架构与科学依据的网页版演示稿",
    href: "/presentation",
    flag: null,
    placement: ["home"],
    homeCategory: "help",
    iconKey: "play",
    order: 60,
  },
  {
    id: "guide",
    title: "使用指南",
    description: "快速上手指南，包含注册、文献导入、Agent 协作写作到导出的完整步骤",
    href: "/guide",
    flag: null,
    placement: ["home"],
    homeCategory: "help",
    iconKey: "book-open",
    order: 70,
  },
];

export const MODULE_ICON_MAP: Record<ModuleIconKey, LucideIcon> = {
  "file-text": FileText,
  layout: Layout,
  database: Database,
  search: Search,
  "bar-chart": BarChart3,
  radar: Radar,
  "book-open": BookOpen,
  play: Play,
  flask: FlaskConical,
  "graduation-cap": GraduationCap,
};

export function listModules(options?: {
  placement?: ModulePlacement;
}): AppModule[] {
  let modules = APP_MODULES.filter(isModuleEnabled);
  if (options?.placement) {
    modules = modules.filter((m) => m.placement.includes(options.placement!));
  }
  return modules.sort((a, b) => a.order - b.order);
}

const HOME_CATEGORY_ORDER: HomeModuleCategory[] = ["core", "tools", "help"];

export function groupHomeModules(): Record<HomeModuleCategory, AppModule[]> {
  const grouped: Record<HomeModuleCategory, AppModule[]> = {
    core: [],
    tools: [],
    help: [],
  };
  for (const appModule of listModules({ placement: "home" })) {
    const category = appModule.homeCategory ?? "tools";
    grouped[category].push(appModule);
  }
  return grouped;
}

export const HOME_SECTION_LABELS: Record<HomeModuleCategory, string> = {
  core: "写作核心",
  tools: "数据与质量",
  help: "帮助与说明",
};

export { HOME_CATEGORY_ORDER };

export function getModuleHref(module: AppModule, projectId?: string | null): string {
  if (module.requiresProjectId && projectId) {
    return `${module.href}?id=${encodeURIComponent(projectId)}`;
  }
  return module.href;
}

export function getModuleById(id: string): AppModule | undefined {
  return APP_MODULES.find((m) => m.id === id);
}
