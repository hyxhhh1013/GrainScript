"use client";

import React from "react";
import Link from "next/link";
import {
  Clock, Quote, Search, Lightbulb, Code2, Zap,
  CheckCircle2, PenTool, ShieldCheck, Wrench, Library, Microscope,
  BookOpenCheck, FileText, ExternalLink, Layers, Sparkles,
} from "lucide-react";
import { motion } from "framer-motion";
import { WritingPipelineDemo } from "./writing-pipeline-demo";
import { FakeReferencesDemo } from "./fake-references-demo";
import { CitationCheckDemo } from "./citation-check-demo";
import { ProblemSolutionDemo } from "./problem-solution-demo";
import { ArchitectureDiagram } from "./architecture-diagram";
import { WhyTwoModels } from "./why-two-models";
import { QualityDimensions } from "./quality-dimensions";
import { LiveKnowledgeStats, LiveChartCount } from "./live-knowledge-stats";
import { SITE_CONFIG } from "@/lib/site-config";

const E = [0.22, 1, 0.36, 1] as const;
const fade = (d = 0) => ({
  initial: { opacity: 0, y: 32 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.65, delay: d, ease: E } },
});
const Em = ({ children }: { children: React.ReactNode }) => (
  <span className="text-emerald-400">{children}</span>
);
const EmR = ({ children }: { children: React.ReactNode }) => (
  <span className="text-rose-400">{children}</span>
);

function T({
  children,
  delay = 0,
  size = "5xl",
}: {
  children: React.ReactNode;
  delay?: number;
  size?: string;
}) {
  const s =
    size === "9xl"
      ? "text-7xl md:text-9xl"
      : size === "7xl"
        ? "text-5xl md:text-7xl"
        : "text-4xl md:text-6xl";
  return (
    <motion.h2
      {...fade(delay)}
      className={`${s} font-black leading-[1.1] tracking-tight text-white text-center max-w-5xl`}
    >
      {children}
    </motion.h2>
  );
}

function P({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  return (
    <motion.p
      {...fade(delay)}
      className="text-xl md:text-2xl text-white/35 font-light tracking-wide text-center max-w-3xl"
    >
      {children}
    </motion.p>
  );
}

function N({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  return (
    <motion.p
      {...fade(delay)}
      className="text-base md:text-lg text-white/40 font-light leading-relaxed text-center max-w-3xl"
    >
      {children}
    </motion.p>
  );
}

function C({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  return (
    <motion.div {...fade(delay)} className="flex flex-col items-center text-center gap-2">
      {children}
    </motion.div>
  );
}

function R({
  children,
  delay = 0,
  gap = "gap-16",
}: {
  children: React.ReactNode;
  delay?: number;
  gap?: string;
}) {
  return (
    <motion.div {...fade(delay)} className={`flex items-center justify-center ${gap} flex-wrap`}>
      {children}
    </motion.div>
  );
}

function X({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  return (
    <motion.p
      {...fade(delay)}
      className="text-sm text-white/25 font-light tracking-wide text-center"
    >
      {children}
    </motion.p>
  );
}

export type Act =
  | "hook"
  | "story"
  | "research"
  | "pain"
  | "solution"
  | "results"
  | "process"
  | "close";

export interface SlideContent {
  id: string;
  title: string;
  subtitle?: string;
  content: React.ReactNode;
}

const DISCIPLINES = [
  "农业与生态",
  "材料与热化学",
  "环境科学",
  "生命科学",
  "化学工程",
  "食品科学",
  "通用理工科",
];

const PROMPT_HIGHLIGHTS = [
  "证据强度分级 · 禁止「首次」「证明」等无依据过度措辞",
  "Results 句式铁律 · 客观报告，保留统计检验与重复设计",
  "Discussion 逻辑链 · 发现 → 机制 → 对比 → 局限 → 展望",
  "Overclaim 检测 · 跨章节一致性扫描，避免夸大与矛盾",
];

/** 开源产品交互演示主流程 */
export const slides: (SlideContent & { act: Act })[] = [
  // ── Hook ──
  {
    id: "cover",
    act: "hook",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-12">
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 1, ease: E }}
          className="relative"
        >
          <motion.div
            animate={{ opacity: [0.15, 0.35, 0.15] }}
            transition={{ duration: 3, repeat: Infinity }}
            className="absolute inset-0 bg-emerald-400 blur-[120px] rounded-full scale-150"
          />
          <BookOpenCheck className="w-20 h-20 md:w-24 md:h-24 text-emerald-400 relative" />
        </motion.div>
        <div className="space-y-4 text-center">
          <motion.h1
            {...fade(0.3)}
            className="text-7xl md:text-9xl font-black tracking-tighter text-white"
          >
            {SITE_CONFIG.siteName}
          </motion.h1>
          <motion.p
            {...fade(0.5)}
            className="text-2xl md:text-3xl text-emerald-400/60 font-light tracking-[0.25em]"
          >
            {SITE_CONFIG.englishName}
          </motion.p>
        </div>
        <N delay={0.8}>开源、证据驱动的科研论文 AI 写作工作台</N>
        <motion.div {...fade(1.1)} className="pt-6 space-y-1 text-center">
          <p className="text-xs text-white/30 tracking-[0.25em] uppercase">
            Local RAG · Multi-Agent Verification · Citation Grounding · MIT License
          </p>
        </motion.div>
      </div>
    ),
  },

  {
    id: "hook-crisis",
    act: "hook",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-8 max-w-3xl">
        <motion.p {...fade(0)} className="text-2xl md:text-3xl text-white/60 font-light text-center">
          做了三年实验，终于开始写论文——
        </motion.p>
        <motion.p
          {...fade(0.4)}
          className="text-lg text-white/30 font-light text-center leading-relaxed"
        >
          用通用大模型生成综述，参考文献格式工整、DOI 齐全。
          <br />
          直到投稿后收到意见：
        </motion.p>
        <motion.div {...fade(0.9)} className="w-full h-px bg-white/10 my-2" />
        <motion.p
          {...fade(1.1)}
          className="text-4xl md:text-6xl font-black text-rose-400 text-center leading-tight"
        >
          「参考文献 [3]
          <br />
          不存在，请核实。」
        </motion.p>
        <motion.p {...fade(1.5)} className="text-base text-white/35 font-light text-center">
          — 审稿人回信
        </motion.p>
        <N delay={1.8}>
          10 条引用里超过一半查无此文。<span className="text-rose-400/70">科研写作不能容忍幻觉。</span>
        </N>
      </div>
    ),
  },

  {
    id: "hook-evidence",
    act: "hook",
    title: "",
    content: (
      <div className="flex flex-col md:flex-row items-center justify-center gap-12 md:gap-20 max-w-5xl">
        <motion.div {...fade(0)} className="flex-1 text-center space-y-4">
          <p className="text-8xl md:text-9xl font-black leading-none text-white">
            60<span className="text-white/30">–</span>80
            <span className="text-3xl align-super">%</span>
          </p>
          <P delay={0.2}>无检索约束时的引用幻觉风险</P>
          <N delay={0.5}>格式看似完美，实则作者、年份或 DOI 拼接编造</N>
        </motion.div>
        <motion.div {...fade(0.3)} className="w-px h-32 bg-white/10 hidden md:block" />
        <motion.div {...fade(0.4)} className="flex-1 text-center space-y-4">
          <p className="text-8xl md:text-9xl font-black leading-none text-white">
            <Em>100</Em>
            <span className="text-3xl align-super">%</span>
          </p>
          <P delay={0.2}>GrainScript 强制引用本地真实文献</P>
          <motion.p {...fade(0.8)} className="text-lg text-white/45 font-light italic">
            越界编号自动拦截，每条主张可<Em>溯源原文</Em>。
          </motion.p>
        </motion.div>
      </div>
    ),
  },

  // ── Pain ──
  {
    id: "real-painpoints",
    act: "pain",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-10">
        <T size="7xl">
          科研写作的
          <br />
          <EmR>三大核心痛点</EmR>
        </T>
        <R delay={0.4} gap="gap-12 md:gap-16">
          {[
            {
              s: "「幻觉引用」",
              r: "参考文献查无此文",
              d: "通用模型按概率续写\n缺乏本地文献库接地",
              I: Quote,
            },
            {
              s: "「违背规范」",
              r: "Overclaim 与逻辑割裂",
              d: "Results 与 Discussion 混写\n跨章节数值前后矛盾",
              I: FileText,
            },
            {
              s: "「机械劳动」",
              r: "排版制图耗时过多",
              d: "引用重排、期刊格式与作图\n挤占核心科研思考时间",
              I: Clock,
            },
          ].map((x, i) => (
            <C key={i} delay={0.6 + i * 0.2}>
              <x.I className="w-6 h-6 text-white/25" />
              <p className="text-xs text-rose-400/60 mt-1">{x.s}</p>
              <p className="text-lg font-bold text-white mt-1 whitespace-pre-line leading-snug">
                {x.r}
              </p>
              <p className="text-xs text-white/35 font-light mt-2 whitespace-pre-line">{x.d}</p>
            </C>
          ))}
        </R>
        <N delay={1.4}>
          AI 不该替代科研判断，而是用<Em>可验证的工程流水线</Em>放大研究者的效率
        </N>
      </div>
    ),
  },

  {
    id: "pain-fake-cite",
    act: "pain",
    title: "",
    content: (
      <div className="flex flex-col lg:flex-row items-center justify-center gap-10 max-w-6xl w-full">
        <div className="flex-1 text-center space-y-5">
          <motion.p {...fade(0)} className="text-4xl md:text-5xl font-black text-white">
            一眼真，
            <br />
            <EmR>实则编造</EmR>
          </motion.p>
          <N delay={0.3}>格式完美 · DOI 齐全 · 却查无此文</N>
          <X delay={0.6}>点击右侧互动卡片，体验引用核查机制</X>
        </div>
        <motion.div {...fade(0.4)} className="flex-1 w-full max-w-md">
          <FakeReferencesDemo mode="manual" />
        </motion.div>
      </div>
    ),
  },

  {
    id: "pain-solutions",
    act: "pain",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-8 w-full max-w-5xl">
        <T size="7xl">三个痛点，三层工程解法</T>
        <div className="grid md:grid-cols-2 gap-8 w-full items-center">
          <div className="space-y-6 text-center md:text-left">
            <div>
              <motion.p {...fade(0.3)} className="text-2xl font-black text-white">
                证据<span className="text-emerald-400">接地</span>
              </motion.p>
              <N delay={0.4}>本地混合 RAG + 实验数据 EvidenceClaim，引用越界硬拦截</N>
            </div>
            <div>
              <motion.p {...fade(0.6)} className="text-2xl font-black text-white">
                规则<span className="text-amber-400">编码</span>
              </motion.p>
              <N delay={0.7}>将学术写作规范、统计严谨性与审稿清单固化进多阶段管道</N>
            </div>
          </div>
          <motion.div {...fade(0.5)}>
            <ProblemSolutionDemo />
          </motion.div>
        </div>
        <R delay={1} gap="gap-16">
          {[
            { t: "混合 RAG 知识库", d: "BM25 + 向量 RRF，只引真实文献", I: Library },
            { t: "模块化写作规范", d: "IMRAD / Overclaim / 证据分级", I: Microscope },
            { t: "多代理协作管道", d: "Writer → Verifier → Refiner", I: Wrench },
          ].map((x, i) => (
            <C key={i} delay={1.1 + i * 0.1}>
              <x.I className="w-5 h-5 text-emerald-400/50" />
              <p className="text-base font-bold text-white mt-1">{x.t}</p>
              <p className="text-[11px] text-white/35 font-light">{x.d}</p>
            </C>
          ))}
        </R>
      </div>
    ),
  },

  // ── Solution ──
  {
    id: "architecture",
    act: "solution",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-8">
        <T size="7xl">
          六层<Em>解耦架构</Em>
        </T>
        <P delay={0.2}>从文献入库、实验数据解析到多格式导出，每一层职责清晰</P>
        <motion.div {...fade(0.5)}>
          <ArchitectureDiagram />
        </motion.div>
        <N delay={1}>Next.js 16 + Prisma/PostgreSQL + LangGraph + Python Matplotlib</N>
      </div>
    ),
  },

  {
    id: "rag-directions",
    act: "solution",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-8">
        <T size="7xl">
          私有 <Em>RAG</Em> 文献库 · 全学科适用
        </T>
        <R delay={0.3} gap="gap-16 md:gap-20">
          <LiveKnowledgeStats />
        </R>
        <R delay={0.7} gap="gap-5">
          {DISCIPLINES.map((name, i) => (
            <C key={name} delay={0.8 + i * 0.06}>
              <Layers className="w-4 h-4 text-emerald-400/40" />
              <p className="text-sm font-bold text-white">{name}</p>
            </C>
          ))}
        </R>
        <N delay={1.4}>上传任意领域 PDF 自动建库 · 数据完全私有化保存在本地</N>
      </div>
    ),
  },

  {
    id: "pipeline-models",
    act: "solution",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-8 w-full max-w-5xl">
        <T size="7xl">Writer → Verifier → Refiner</T>
        <motion.div {...fade(0.3)} className="w-full max-w-2xl scale-90 origin-center">
          <WhyTwoModels />
        </motion.div>
        <R delay={0.6} gap="gap-10 md:gap-14">
          {[
            { t: "Writer", w: "DeepSeek / OpenAI / Ollama", d: "按 IMRAD 结构流式撰写初稿", I: PenTool },
            { t: "Verifier", w: "独立核查模型", d: "对照文献原文与实验数据逐条核验", I: ShieldCheck },
            { t: "Refiner", w: "主编级修订", d: "按核查清单定向修正，保留核心论点", I: Wrench },
          ].map((x, i) => (
            <C key={i} delay={0.8 + i * 0.15}>
              <x.I className="w-7 h-7 text-emerald-400/50" />
              <p className="text-xl font-bold text-white mt-2">{x.t}</p>
              <p className="text-[10px] text-emerald-400/45 font-mono tracking-wider">{x.w}</p>
              <p className="text-xs text-white/40 font-light mt-1 max-w-[200px]">{x.d}</p>
            </C>
          ))}
        </R>
        <N delay={1.4}>支持任意 OpenAI-Compatible 端点 · 不同角色可绑定不同模型交叉核查</N>
      </div>
    ),
  },

  {
    id: "domain-quality",
    act: "solution",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-8 w-full max-w-5xl">
        <T size="7xl">学术规范编码 + 质量门禁</T>
        <div className="grid md:grid-cols-2 gap-8 w-full items-start">
          <div className="space-y-2.5">
            <P delay={0.2}>模块化 Prompt 规则体系</P>
            {PROMPT_HIGHLIGHTS.map((x, i) => (
              <motion.div key={i} {...fade(0.4 + i * 0.1)} className="flex items-start gap-2">
                <span className="text-[10px] font-mono text-emerald-400/40 w-4 pt-0.5">
                  {i + 1}
                </span>
                <p className="text-xs text-white/55 font-light leading-relaxed">{x}</p>
              </motion.div>
            ))}
          </div>
          <div className="flex flex-col items-center gap-4">
            <P delay={0.3}>多维度审查与导出硬检</P>
            <motion.div {...fade(0.5)}>
              <QualityDimensions />
            </motion.div>
          </div>
        </div>
        <N delay={1.2}>AI 写 + 独立核查 + 确定性引用门禁 = 三道质量防线</N>
      </div>
    ),
  },

  {
    id: "chart-system",
    act: "solution",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-6 w-full max-w-5xl">
        <T size="7xl">
          <LiveChartCount />，数据一键成图
        </T>
        <P delay={0.2}>上传 CSV / XLSX，自动统计分析并生成期刊级科研图表</P>
        <div className="grid grid-cols-3 gap-2.5 w-full max-w-3xl">
          {[
            { src: "/presentation/figures/Fig1_TG_DTG.png", label: "TG/DTG 热重分析" },
            { src: "/presentation/figures/Fig2_XRD.png", label: "XRD 衍射图谱" },
            { src: "/presentation/figures/Fig3_FTIR.png", label: "FTIR 红外光谱" },
            { src: "/presentation/figures/Fig4_ProductDistribution.png", label: "产物分布图" },
            { src: "/presentation/figures/Fig5_GasComposition.png", label: "气体组成分析" },
            { src: "/presentation/figures/Fig6_BioOilComposition.png", label: "多组分堆叠图" },
          ].map((fig, i) => (
            <motion.div
              key={i}
              {...fade(0.4 + i * 0.08)}
              className="rounded-xl overflow-hidden border border-white/[0.08] bg-black/20"
            >
              <img src={fig.src} alt={fig.label} className="w-full h-28 object-contain p-2" />
              <p className="text-[10px] text-white/35 font-light text-center pb-1.5">{fig.label}</p>
            </motion.div>
          ))}
        </div>
        <X delay={1.1}>Python Matplotlib 脚本 + JSON 注册表，轻松扩展自定义图表类型</X>
      </div>
    ),
  },

  // ── Results ──
  {
    id: "real-case",
    act: "results",
    title: "",
    content: (
      <div className="flex flex-col lg:flex-row items-center justify-center gap-12 max-w-6xl">
        <motion.div {...fade(0)} className="flex-1">
          <div className="rounded-2xl overflow-hidden border border-white/10 shadow-2xl shadow-emerald-500/10">
            <img
              src="/presentation/paper-title.png"
              alt="生成的双栏学术论文示例"
              className="max-h-[55vh] w-auto object-contain mx-auto"
            />
          </div>
        </motion.div>
        <motion.div {...fade(0.4)} className="flex-1 space-y-5">
          <p className="text-4xl md:text-5xl font-black text-white leading-tight">
            完整论文<span className="text-emerald-400">端到端产出</span>
          </p>
          <div className="space-y-2.5">
            {[
              { l: "万字完整初稿", d: "IMRAD 完整结构与中英双语摘要" },
              { l: "真实引用溯源", d: "每条参考文献均绑定本地知识库原文" },
              { l: "数据主张绑定", d: "CSV/XLSX 实验数据与正文论述一致" },
              { l: "多模板一键导出", d: "SCI / Nature / IEEE / GB/T 7713（Word / PDF / Markdown）" },
            ].map((x, i) => (
              <div key={i} className="flex items-center gap-3 text-sm text-white/50 font-light">
                <CheckCircle2 className="w-4 h-4 text-emerald-400/60 shrink-0" />
                <span className="font-medium text-white/80">{x.l}</span>
                <span className="text-white/25">— {x.d}</span>
              </div>
            ))}
          </div>
        </motion.div>
      </div>
    ),
  },

  {
    id: "plagiarism-check",
    act: "results",
    title: "",
    content: (
      <div className="flex flex-col lg:flex-row items-center justify-center gap-12 max-w-6xl">
        <div className="flex-1 text-center space-y-5">
          <motion.p {...fade(0)} className="text-[8rem] md:text-[10rem] font-black leading-none text-white">
            <span className="text-emerald-400">11</span>
            <span className="text-3xl align-super">%</span>
          </motion.p>
          <P delay={0.3}>第三方查重实测样例</P>
          <N delay={0.6}>
            内置本地库 + 跨项目查重与 AI 改写建议，
            <br />
            在投稿前提前消除重复率隐患。
          </N>
        </div>
        <motion.div {...fade(0.4)} className="flex-1">
          <div className="rounded-2xl overflow-hidden border border-white/10 shadow-2xl">
            <img
              src="/presentation/plagiarism-report.png"
              alt="查重检测报告示例"
              className="max-h-[50vh] w-auto object-contain mx-auto"
            />
          </div>
        </motion.div>
      </div>
    ),
  },

  // ── Live Demo & Close ──
  {
    id: "live-demo-bridge",
    act: "process",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-10 max-w-3xl">
        <motion.div {...fade(0)} className="relative">
          <motion.div
            animate={{ opacity: [0.1, 0.25, 0.1] }}
            transition={{ duration: 2.5, repeat: Infinity }}
            className="absolute inset-0 bg-emerald-400 blur-[80px] rounded-full scale-150"
          />
          <Sparkles className="w-16 h-16 text-emerald-400/70 relative mx-auto" />
        </motion.div>
        <T size="7xl">
          立即体验<Em>科研工作台</Em>
        </T>
        <P delay={0.3}>上传本地 PDF 与实验表格，亲自体验 7 步证据驱动写作管道</P>
        <motion.div {...fade(0.6)} className="flex flex-wrap items-center justify-center gap-4">
          <Link
            href="/workbench"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 text-sm font-medium hover:bg-emerald-500/30 transition-colors"
          >
            打开写作工作台 <ExternalLink className="w-4 h-4" />
          </Link>
          <Link
            href="/knowledge"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white/5 border border-white/15 text-white/75 text-sm font-medium hover:bg-white/10 transition-colors"
          >
            浏览文献知识库
          </Link>
        </motion.div>
      </div>
    ),
  },

  {
    id: "open-source",
    act: "close",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-10 max-w-4xl">
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.9, ease: E }}
          className="relative"
        >
          <motion.div
            animate={{ opacity: [0.15, 0.35, 0.15] }}
            transition={{ duration: 3, repeat: Infinity }}
            className="absolute inset-0 bg-emerald-400 blur-[120px] rounded-full scale-150"
          />
          <BookOpenCheck className="w-16 h-16 md:w-20 md:h-20 text-emerald-400 relative" />
        </motion.div>
        <T size="7xl">
          开源共建 · <Em>MIT License</Em>
        </T>
        <R delay={0.4} gap="gap-12">
          {[
            { l: "Docker 一键部署", I: Zap },
            { l: "任意 OpenAI-Compatible 模型", I: Code2 },
            { l: "可扩展期刊与图表模板", I: Search },
            { l: "欢迎 Issue & PR 贡献", I: Lightbulb },
          ].map((x, j) => (
            <C key={j} delay={0.5 + j * 0.1}>
              <x.I className="w-6 h-6 text-emerald-400/50" />
              <p className="text-sm font-medium text-white/70 mt-1">{x.l}</p>
            </C>
          ))}
        </R>
        <motion.p {...fade(1.1)} className="text-3xl md:text-5xl font-black text-white text-center">
          让每一句学术论述，都有据可查<span className="text-emerald-400">。</span>
        </motion.p>
        <p className="text-xs text-white/25 tracking-[0.25em] uppercase">
          {SITE_CONFIG.siteName} · {SITE_CONFIG.englishName}
        </p>
      </div>
    ),
  },
];

/** 交互演示补充页：访问 /presentation?backup=1 */
export const slidesBackup: (SlideContent & { act: Act })[] = [
  {
    id: "pipeline-demo",
    act: "solution",
    title: "",
    content: (
      <div className="flex flex-col items-center justify-center gap-8 w-full max-w-4xl">
        <T size="7xl">多代理管道演示</T>
        <motion.div {...fade(0.4)} className="w-full">
          <WritingPipelineDemo />
        </motion.div>
        <N delay={0.8}>逐字生成 → 逐条核查 → 自动修正</N>
      </div>
    ),
  },
  {
    id: "cite-compare",
    act: "solution",
    title: "",
    content: (
      <div className="flex flex-col lg:flex-row items-center justify-center gap-12 max-w-5xl">
        <motion.div {...fade(0)} className="flex-1 text-center space-y-4">
          <p className="text-xs text-rose-400/50 tracking-[0.3em] uppercase">无约束大模型</p>
          <p className="text-3xl font-black text-white/60">
            10 条引用 → <EmR>高幻觉风险</EmR>
          </p>
        </motion.div>
        <motion.div {...fade(0.3)} className="flex-1 w-full">
          <CitationCheckDemo />
        </motion.div>
      </div>
    ),
  },
];

export const tagMap: Record<string, string> = {
  cover: "概览",
  "hook-crisis": "背景",
  "hook-evidence": "核查对比",
  "real-painpoints": "核心痛点",
  "pain-fake-cite": "引用陷阱",
  "pain-solutions": "工程解法",
  architecture: "系统架构",
  "rag-directions": "知识库",
  "pipeline-models": "写作管道",
  "domain-quality": "质量保障",
  "chart-system": "科研绘图",
  "real-case": "论文产出",
  "plagiarism-check": "查重验证",
  "live-demo-bridge": "在线体验",
  "open-source": "开源共建",
  "pipeline-demo": "管道动画",
  "cite-compare": "引用对比",
};
