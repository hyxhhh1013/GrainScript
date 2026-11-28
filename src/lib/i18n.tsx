"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type Locale = "zh" | "en";

const STORAGE_KEY = "grainscript_locale";

export const I18N_MESSAGES = {
  zh: {
    brand: {
      orgName: "证据驱动科研写作工作台",
      footerSubtitle: "本地 RAG · 引用硬门禁 · GB/T 7713 + SCI 双轨排版",
    },
    nav: {
      guide: "使用指南",
      presentation: "演示文档",
      admin: "进入后台",
      logout: "退出",
      login: "登录",
      switchLangTitle: "Switch to English",
    },
    home: {
      eyebrow: "Evidence-Grounded Academic Writing",
      heroReturning: "回到你的论文工作台",
      heroFresh: "在私有文献库里，把论文写得更稳",
      heroDesc:
        "本地混合 RAG · 多代理核查 · 引用越界硬门禁 · GB/T 7713 与 SCI 双轨排版，面向全学科科研写作。",
      recentEdit: "最近编辑",
      untitledPaper: "未命名论文",
      projectsInProgress: "个项目进行中",
      sectionsUnit: "章节",
      continueWriting: "继续写作",
      agentCollab: "Agent 协作",
      newProject: "新建",
      allProjects: "全部项目",
      otherProjects: "其他项目",
      quickStartTitle: "快速开始三步闭环",
      quickStartSub: "支持综述与创新型研究论文",
      step01Title: "选择类型与方向",
      step01Sub: "从方向路线图桥接或直接创建综述/研究论文，自动初始化科研护照",
      step02Title: "导入文献与数据",
      step02Sub: "关联私有 PDF 文献库与实验数据资产，建立可溯源的语义证据链",
      step03Title: "Agent 协同写作",
      step03Sub: "大纲确认、数据分析出图、分节撰写与引用越界硬门禁一站式推进",
      createFirstPaper: "新建第一篇论文",
      browseLibrary: "浏览文献库",
      readGuide: "阅读使用指南",
      overviewEyebrow: "Workspace Overview",
      overviewTitle: "工作台概览",
      statProjects: "论文项目",
      statPapers: "知识库文献",
      statCategories: "文献分类",
      statLastActivity: "最近活动",
      baselineTitle: "质量与排版基线",
      cap1: "私有 RAG 文献语义接地",
      cap2: "引用越界与错引硬门禁",
      cap3: "GB/T 7713 与 SCI 双轨导出",
      statusDraft: "草稿",
      statusWriting: "写作中",
      statusRevising: "修改中",
      statusDone: "已完成",
      helpFooterNote: "从研究方向规划到八阶段科研护照（PaperPassport）的完整闭环说明",
      sectionCore: "写作核心",
      sectionTools: "数据与质量",
      sectionHelp: "帮助与说明",
    },
    directions: {
      heading: "研究方向",
      loading: "正在加载方向数据…",
      unauthTitle: "研究方向 · 资产盘点与路线图",
      unauthDesc:
        "方向战略规划（实验资产盘点、Socratic 预承诺、8 维度分析与论文路线图）按账号隔离，登录后即可管理。",
      loginToView: "登录后查看",
    },
    modules: {
      workbenchTitle: "科研工作台",
      workbenchDesc: "集成式论文创作环境，支持数据分析、大纲生成、AI 扩写与实时预览",
      academicPaperTitle: "AI 写作引导",
      academicPaperDesc: "基于八阶段科研护照（PaperPassport），由 AI Agent 协同完成数据分析、配图与分节撰写",
      projectsTitle: "项目管理",
      projectsDesc: "统筹管理多篇综述与研究论文的创作进度，支持多项目切换、阶段归档与双轨格式导出",
      knowledgeTitle: "文献库",
      knowledgeDesc: "管理私有 PDF 文献库，支持原文阅读、混合语义检索与 AI 划词翻译",
      plagiarismTitle: "质量中心",
      plagiarismDesc: "提交前一站式质量检查：多源查重、AI 降重、四维度论文审查",
      plotTitle: "数据绘图",
      plotDesc: "多面板组合、配色预设、显著性标注与 DPI 导出，面向 SCI 与核心期刊排版精修",
      xrdLabTitle: "光谱分析",
      xrdLabDesc: "XRD 多谱叠加、寻峰拟合、Scherrer 晶粒尺寸计算与 XPS 分峰精修",
      presentationTitle: "项目演示文档",
      guideTitle: "使用指南",
    },
    auth: {
      loginTitle: "登录账号",
      registerTitle: "注册账号",
      nameLabel: "姓名",
      namePlaceholder: "你的名字",
      emailLabel: "邮箱",
      emailPlaceholder: "you@example.com",
      passwordLabel: "密码",
      passwordPlaceholder: "至少 8 位",
      confirmPasswordLabel: "确认密码",
      confirmPasswordPlaceholder: "再次输入密码",
      loginBtn: "登录",
      registerBtn: "注册",
      noAccount: "没有账号？",
      hasAccount: "已有账号？",
      loginSuccess: "登录成功",
      loginFailed: "登录失败",
      registerSuccess: "注册成功",
    },
    guide: {
      title: "使用指南",
      subtitle: "禾书耕文 GrainScript — 从空项目到带真实引用的可编辑论文草稿",
      viewDemo: "项目演示",
      openWorkbench: "打开 Agent 工作台",
      calloutTitle: "快速上手说明",
      calloutBodyPrefix: "这不是通用聊天。主入口是工作台里的",
      calloutBodySuffix:
        "：对着你的私有文献库和当前论文草稿协作，正文写进项目章节。上手就四步——注册、建项目、准备文献、跟 Agent 说要写哪一节。文献越相关，草稿越像样；没有数据不要硬写结果。",
      calloutWarn: "Agent 给的是可编辑草稿。引用、实验数字、是否 overclaim，投稿前必须人审。",
      advancedBadge: "进阶",
      footerPrefix: "遇到问题？欢迎前往",
      footerSuffix: "反馈，或联系当前站点管理员",
      linkAgent: "选已有项目进 Agent",
      linkKnowledge: "知识库",
      linkPlot: "期刊精修 / 绘图页",
    },
    knowledge: {
      title: "知识库管理",
      subtitle: "集成混合检索与分类管理，支持高效组织私有 PDF 文献库",
      localTab: "本地库",
      externalTab: "外部文献搜索",
    },
  },
  en: {
    brand: {
      orgName: "Evidence-Grounded AI Writing Workbench",
      footerSubtitle: "Local Hybrid RAG · Hard Citation Grounding · SCI & GB/T 7713 Export",
    },
    nav: {
      guide: "Guide",
      presentation: "Showcase",
      admin: "Admin",
      logout: "Sign out",
      login: "Sign in",
      switchLangTitle: "切换为中文",
    },
    home: {
      eyebrow: "Evidence-Grounded Academic Writing",
      heroReturning: "Welcome back to your workbench",
      heroFresh: "Draft grounded papers from your own PDF library",
      heroDesc:
        "Local hybrid RAG · Multi-agent verification · Hard citation grounding · SCI & GB/T 7713 dual-track export for STEM research.",
      recentEdit: "Recent Draft",
      untitledPaper: "Untitled Paper",
      projectsInProgress: "active projects",
      sectionsUnit: "sections",
      continueWriting: "Continue Writing",
      agentCollab: "Agent Workspace",
      newProject: "New",
      allProjects: "All Projects",
      otherProjects: "Other Projects",
      quickStartTitle: "3-Step Quick Start",
      quickStartSub: "Supports both Review & Original Research manuscripts",
      step01Title: "Choose Type & Scope",
      step01Sub: "Start from a research roadmap or create a review/research paper with PaperPassport",
      step02Title: "Index PDFs & Data",
      step02Sub: "Connect your private PDF library and CSV/XLSX tables to build traceable evidence",
      step03Title: "Agent-Guided Drafting",
      step03Sub: "Outline confirmation, scientific plotting, section drafting, and citation verification",
      createFirstPaper: "Create First Paper",
      browseLibrary: "Browse Library",
      readGuide: "Read Guide",
      overviewEyebrow: "Workspace Overview",
      overviewTitle: "Workspace Overview",
      statProjects: "Projects",
      statPapers: "Indexed Papers",
      statCategories: "Categories",
      statLastActivity: "Last Activity",
      baselineTitle: "Quality & Export Baseline",
      cap1: "Local hybrid RAG semantic grounding",
      cap2: "Hard gate against out-of-range citations",
      cap3: "SCI, Nature, IEEE & GB/T 7713 export",
      statusDraft: "Draft",
      statusWriting: "Writing",
      statusRevising: "Revising",
      statusDone: "Completed",
      helpFooterNote: "End-to-end guide from research planning to the 8-phase PaperPassport workflow",
      sectionCore: "Writing Core",
      sectionTools: "Data & Quality",
      sectionHelp: "Docs & Showcase",
    },
    directions: {
      heading: "Research Directions",
      loading: "Loading research directions…",
      unauthTitle: "Research Directions · Asset Inventory & Roadmap",
      unauthDesc:
        "Strategic research planning (experimental asset audit, Socratic pre-commitment, 8-dimension rubric, and paper roadmap) is scoped per account.",
      loginToView: "Sign in to view",
    },
    modules: {
      workbenchTitle: "Writing Workbench",
      workbenchDesc: "Unified drafting studio with data analysis, outline tasks, multi-agent expansion & live preview",
      academicPaperTitle: "AI Agent Guide",
      academicPaperDesc: "Guided 8-phase PaperPassport workflow with LangGraph agent planning, plotting & drafting",
      projectsTitle: "Projects",
      projectsDesc: "Track multiple review and research manuscripts with stage snapshots and multi-template export",
      knowledgeTitle: "Knowledge Base",
      knowledgeDesc: "Manage your private PDF library with full-text reader, hybrid semantic search & selection translate",
      plagiarismTitle: "Quality Center",
      plagiarismDesc: "Pre-submission quality suite: multi-source plagiarism detection, rewrite hints & 4D peer review",
      plotTitle: "Scientific Plotting",
      plotDesc: "Multi-panel Python matplotlib charts, palettes, significance markers & high-DPI journal export",
      xrdLabTitle: "Spectroscopy / XRD",
      xrdLabDesc: "XRD pattern overlay, peak fitting, Scherrer crystallite sizing & XPS peak deconvolution",
      presentationTitle: "Product Showcase",
      guideTitle: "User Guide",
    },
    auth: {
      loginTitle: "Sign in",
      registerTitle: "Create Account",
      nameLabel: "Name",
      namePlaceholder: "Your name",
      emailLabel: "Email",
      emailPlaceholder: "you@example.com",
      passwordLabel: "Password",
      passwordPlaceholder: "At least 8 characters",
      confirmPasswordLabel: "Confirm Password",
      confirmPasswordPlaceholder: "Re-enter password",
      loginBtn: "Sign in",
      registerBtn: "Create account",
      noAccount: "No account yet?",
      hasAccount: "Already have an account?",
      loginSuccess: "Signed in successfully",
      loginFailed: "Sign in failed",
      registerSuccess: "Account created successfully",
    },
    guide: {
      title: "User Guide",
      subtitle: "GrainScript — From empty project to evidence-grounded manuscript draft",
      viewDemo: "Showcase",
      openWorkbench: "Open Agent Workbench",
      calloutTitle: "Quick Start Overview",
      calloutBodyPrefix: "GrainScript is not a generic chat box. Your primary entry is the workbench",
      calloutBodySuffix:
        ": collaborate directly against your private PDF library and manuscript sections. Four steps to start — sign up, create a project, prepare literature (or run npm run seed:demo), and ask the Agent to draft.",
      calloutWarn:
        "Agent outputs are editable drafts. Always verify citations, experimental numbers, and claims before submission.",
      advancedBadge: "Advanced",
      footerPrefix: "Need help or found a bug? Open an issue on",
      footerSuffix: "or contact your instance administrator.",
      linkAgent: "Open Agent with Project",
      linkKnowledge: "Knowledge Base",
      linkPlot: "Scientific Plotting",
    },
    knowledge: {
      title: "Knowledge Base",
      subtitle: "Hybrid BM25 + vector search and category management for your private PDF library",
      localTab: "Local Library",
      externalTab: "External Literature Search",
    },
  },
} as const;

export type I18nDictionary = (typeof I18N_MESSAGES)["zh"] | (typeof I18N_MESSAGES)["en"];

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: I18nDictionary;
}

const I18nContext = createContext<I18nContextValue>({
  locale: "zh",
  setLocale: () => {},
  toggleLocale: () => {},
  t: I18N_MESSAGES.zh,
});

export function normalizeLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === "en" || v.startsWith("en-")) return "en";
  if (v === "zh" || v.startsWith("zh-")) return "zh";
  return null;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("zh");

  useEffect(() => {
    try {
      const urlLang = new URLSearchParams(window.location.search).get("lang");
      const fromUrl = normalizeLocale(urlLang);
      if (fromUrl) {
        setLocaleState(fromUrl);
        window.localStorage.setItem(STORAGE_KEY, fromUrl);
        return;
      }
      const saved = normalizeLocale(window.localStorage.getItem(STORAGE_KEY));
      if (saved) {
        setLocaleState(saved);
      }
    } catch {
      /* ignore storage errors */
    }
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale === "en" ? "en" : "zh-CN";
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === "zh" ? "en" : "zh");
  }, [locale, setLocale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale,
      t: locale === "en" ? I18N_MESSAGES.en : I18N_MESSAGES.zh,
    }),
    [locale, setLocale, toggleLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
