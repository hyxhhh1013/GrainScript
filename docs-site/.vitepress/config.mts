import { defineConfig } from "vitepress";

export default defineConfig({
  title: "GrainScript",
  description:
    "Open-source, evidence-grounded AI academic writing workbench with local hybrid RAG, multi-agent verification, hard citation grounding & scientific plotting.",
  base: "/GrainScript/",
  cleanUrls: true,
  lastUpdated: true,
  ignoreDeadLinks: "localhostLinks",
  vite: {
    css: {
      postcss: {
        plugins: [],
      },
    },
  },
  sitemap: {
    hostname: "https://hyxhhh1013.github.io/GrainScript/",
  },
  head: [
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:title", content: "GrainScript — Evidence-Grounded AI Academic Writing Workbench" }],
    [
      "meta",
      {
        property: "og:description",
        content:
          "Local Hybrid RAG · Multi-Agent Verification (Writer → Verifier → Refiner) · Hard Citation Grounding · Python Scientific Plotting · MIT License",
      },
    ],
    [
      "meta",
      {
        property: "og:image",
        content: "https://hyxhhh1013.github.io/GrainScript/social-preview.png",
      },
    ],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
  ],
  themeConfig: {
    search: {
      provider: "local",
    },
    socialLinks: [
      { icon: "github", link: "https://github.com/hyxhhh1013/GrainScript" },
    ],
    footer: {
      message: "Released under the MIT License.",
      copyright: "Copyright © 2026 GrainScript Contributors",
    },
  },
  locales: {
    root: {
      label: "English",
      lang: "en-US",
      themeConfig: {
        nav: [
          { text: "Quick Start", link: "/guide/quick-start" },
          { text: "Models & Ollama", link: "/guide/models" },
          { text: "Architecture", link: "/guide/architecture" },
          { text: "Deployment", link: "/guide/deployment" },
          {
            text: "v0.1.0",
            link: "https://github.com/hyxhhh1013/GrainScript/releases",
          },
        ],
        sidebar: [
          {
            text: "Getting Started",
            items: [
              { text: "Quick Start & Demo Seed", link: "/guide/quick-start" },
              { text: "LLM Providers & Ollama", link: "/guide/models" },
            ],
          },
          {
            text: "Deep Dive",
            items: [
              { text: "Architecture & 7-Step Pipeline", link: "/guide/architecture" },
              { text: "Self-Hosting & Branding", link: "/guide/deployment" },
            ],
          },
        ],
      },
    },
    zh: {
      label: "简体中文",
      lang: "zh-CN",
      link: "/zh/",
      title: "禾书耕文 · GrainScript",
      description:
        "开源、证据驱动的科研论文 AI 写作工作台：本地混合 RAG、多代理核查、引用硬门禁、科研绘图与多模板导出。",
      themeConfig: {
        nav: [
          { text: "快速开始", link: "/zh/guide/quick-start" },
          { text: "模型与 Ollama", link: "/zh/guide/models" },
          { text: "系统架构", link: "/zh/guide/architecture" },
          { text: "私有化部署", link: "/zh/guide/deployment" },
          {
            text: "v0.1.0",
            link: "https://github.com/hyxhhh1013/GrainScript/releases",
          },
        ],
        sidebar: [
          {
            text: "快速上手",
            items: [
              { text: "3 步启动与示例数据", link: "/zh/guide/quick-start" },
              { text: "多模型接入与 Ollama", link: "/zh/guide/models" },
            ],
          },
          {
            text: "核心设计",
            items: [
              { text: "系统架构与 7 步管道", link: "/zh/guide/architecture" },
              { text: "私有化部署与品牌定制", link: "/zh/guide/deployment" },
            ],
          },
        ],
        docFooter: {
          prev: "上一页",
          next: "下一页",
        },
        outline: {
          label: "本页目录",
        },
      },
    },
  },
});
