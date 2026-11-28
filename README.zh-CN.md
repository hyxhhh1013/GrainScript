<div align="center">

<img src="public/social-preview.png" alt="GrainScript Banner" width="100%" />

# 禾书耕文 (GrainScript)

**开源、证据驱动的科研论文 AI 写作工作台**

*本地混合 RAG · 多代理独立核查 · 引用真实性硬门禁 · Python 科研绘图 · 多模板论文导出*

[![License: MIT](https://img.shields.io/badge/License-MIT-1a5632.svg)](LICENSE)
[![CI](https://github.com/hyxhhh1013/GrainScript/actions/workflows/ci.yml/badge.svg)](https://github.com/hyxhhh1013/GrainScript/actions/workflows/ci.yml)
[![在线文档](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E6%96%87%E6%A1%A3-GitHub%20Pages-1a5632.svg)](https://hyxhhh1013.github.io/GrainScript/zh/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black.svg?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6.svg?logo=typescript)](https://www.typescriptlang.org/)
[![Tests](https://img.shields.io/badge/Vitest-2100%2B%20tests-6e9f18.svg?logo=vitest)](package.json)
[![Docker](https://img.shields.io/badge/Docker-Compose%20Ready-2496ed.svg?logo=docker)](docker-compose.yml)
[![PRs Welcome](https://img.shields.io/badge/PRs-Welcome-brightgreen.svg)](CONTRIBUTING.md)

[English](README.md) | **简体中文**

</div>

---

## 为什么做 GrainScript？

通用大模型写论文有三个致命痛点：**胡编参考文献（幻觉引用）、夸大实验结论（Overclaim）、跨章节数据与术语前后矛盾**，且无法直接基于课题组本地 PDF 文献库做可溯源核查。

**禾书耕文（GrainScript）** 是一套可私有化部署的科研论文全流程工作台。它把**“证据接地”**嵌入写作的每一步——从本地文献混合检索、实验数据解析，到 Writer → Verifier → Refiner 三级流水线写作、引用真实性硬门禁、四维度审查、查重降重，直到 SCI / Nature / IEEE / GB/T 7713 多模板导出。

> 项目最初在农业与材料科学实验室打磨成型，现已解耦为**面向全学科理工科科研的通用开源工作台**，支持环境变量自定义机构品牌与可插拔专项模块（如 XRD/XPS 分析）。

### 与常见方案的能力对比

| 能力 | 通用 Chat AI | 传统 Word + Zotero | **GrainScript** |
| :--- | :---: | :---: | :---: |
| **本地 PDF 混合检索（BM25 + 向量 RRF）** | 不支持 | 仅文献检索 | **内置引擎** |
| **引用真实性校验（拒绝编造文献）** | 易产生幻觉 | 人工核对 | **越界拦截 + 原文溯源门禁** |
| **多代理核查（Writer → Verifier → Refiner）** | 单轮生成 | 不支持 | **7 步可观察 SSE 管道** |
| **实验 CSV/XLSX → 证据主张 + 科研绘图** | 临时脚本 | 需切多款软件 | **内置 Python matplotlib + 数据持久化** |
| **跨章节一致性与 Overclaim 扫描** | 不支持 | 人工通读 | **自动扫描 + 合并修复不覆盖** |
| **私有化部署 & 任意 OpenAI-Compatible / Ollama** | 云端绑定 | 不适用 | **完全私有化，自由切换模型** |

---

## 效果预览

| 科研数据绘图产出 | 本地 + 跨库查重报告 |
| :---: | :---: |
| ![科研绘图](public/presentation/paper-chart-yield.png) | ![查重报告](public/presentation/plagiarism-report.png) |
| **期刊双栏论文一键导出** | **XRD / 谱图专项分析** |
| ![双栏论文导出](public/presentation/paper-title.png) | ![XRD 图谱](public/presentation/figures/Fig2_XRD.png) |

---

## 核心特性

- **LangGraph 科研智能体（Agent）**：会话式协作助手，支持自主规划、检索本地文献库、调用 `write_section` 写回章节并实时推送管道进度，支持上传 PDF/DOCX/CSV/XLSX 附件及多模态图表视觉理解。
- **7 步可观察证据驱动写作管道**：
  ```mermaid
  flowchart LR
      A[大纲任务 / Agent] --> B[混合 RAG 检索]
      B --> C[EvidencePack 证据整理]
      C --> D[Writer 流式初稿]
      D --> E[独立 Verifier 审稿核查]
      E --> F[Refiner 主编修正]
      F --> G[引用校验 + 数据溯源门禁]
  ```
- **双模式论文写作**：
  - **综述模式（Review）**：文献驱动，严格基于检索到的 `[1]…[N]` 片段组织论述，越界引用自动剥离并告警。
  - **研究论文模式（Research）**：数据驱动，上传 CSV/XLSX 自动提炼 `EvidenceClaim` 并在正文生成与核查阶段溯源。
- **全流程质量闭环（Passport Phase 0–7）**：选题与大纲 → 分节扩写 → 跨章节一致性/Overclaim 扫描 → 四维度论文审查（学术/论证/结构/诚信）→ 查重与改写建议 → 导出前引用硬检 → Word / PDF / Markdown 导出（SCI / Nature / IEEE / GB/T 7713 / CAS）。
- **科研绘图与专项分析**：内置 Python `matplotlib` 绘图（分组柱状图、堆积图、折线图、期刊三线表）及可选 XRD/XPS 分峰分析。
- **多模型自由接入（OpenAI-Compatible）**：原生支持 **DeepSeek、OpenAI、OpenRouter、智谱 GLM、硅基流动、本地 Ollama / vLLM**；支持为 `Writer` / `Verifier` / `Refiner` / `Planner` 独立配置不同模型，支持管理后台 30s 热加载与多 Key 轮转。

---

## 快速开始（Docker 3 步启动）

### 1. 克隆项目并配置环境变量

```bash
git clone https://github.com/hyxhhh1013/GrainScript.git
cd GrainScript
cp .env.example .env
```

编辑 `.env`，设置随机 `JWT_SECRET` 以及**任意一个 LLM API Key**：

```bash
# 方式 A：默认 DeepSeek
DEEPSEEK_API_KEY=sk-your-key

# 方式 B：任意 OpenAI-Compatible 端点（OpenAI / OpenRouter / Ollama / vLLM）
# OPENAI_BASE_URL=https://api.openai.com/v1
# OPENAI_API_KEY=sk-your-key
# OPENAI_MODEL=gpt-4o
```

### 2. 一键启动服务

```bash
docker compose up -d --build
```

> **提示**：
> - 在 `.env` 中设置 `SEED_DEMO=1`（或本地运行 `npm run seed:demo`），即可一键导入示范研究项目、4 篇可检索示例文献与 [`examples/demo/sample-experiment.csv`](examples/demo/sample-experiment.csv)（示范账号：`demo@grainscript.dev` / `demo123456`）；
> - 如需容器内服务端 PDF 导出，可在 `.env` 中设置 `INSTALL_PLAYWRIGHT=true` 后重新构建镜像。

### 3. 开始写作

访问 **[http://localhost:3000](http://localhost:3000)** → 注册账号 → 上传本地 PDF 文献或实验数据 → 开启带真实引用溯源的论文写作。

---

## 本地开发部署（非 Docker）

**环境要求**：Node.js 20+、PostgreSQL 15+、Python 3.10+（科研绘图所需）。

```bash
# 1. 安装依赖
npm install --legacy-peer-deps

# 2. 可选：安装服务端 PDF 导出所需 Chromium
npx playwright install chromium

# 3. 复制环境变量模板并填写 DATABASE_URL 与模型 Key
cp .env.example .env

# 4. 初始化 Prisma 与 PostgreSQL 表结构
npx prisma generate
npx prisma db push

# 5. 可选：将 PDF 放入 papers/ 目录并构建本地 RAG 索引
npm run index-docs

# 6. 启动开发服务
npm run dev
```

---

## 模型与品牌配置指南

| 场景 | 对应环境变量 |
| :--- | :--- |
| **DeepSeek（默认）** | `DEEPSEEK_API_KEY`，可选 `DEEPSEEK_MODEL` |
| **OpenAI / OpenRouter / 硅基流动** | `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL` |
| **本地 Ollama / vLLM** | `OPENAI_BASE_URL=http://localhost:11434/v1`、`OPENAI_API_KEY=ollama`、`OPENAI_MODEL=qwen2.5:14b` |
| **独立核查模型（Verifier / Planner）** | `ZHIPU_API_KEY`（或 `VERIFIER_BASE_URL`、`VERIFIER_API_KEY`、`VERIFIER_MODEL`） |
| **自定义站点/实验室品牌** | `NEXT_PUBLIC_SITE_NAME`、`NEXT_PUBLIC_ORG_NAME`、`NEXT_PUBLIC_LOGO_URL` |

完整变量说明（含 RAG 向量嵌入、多 Key 轮转、并发队列与模块开关）见 [`.env.example`](.env.example)。

---

## 常用开发命令

```bash
npm run dev              # 启动开发服务
npm run build            # 生产构建（standalone）
npm run check            # typecheck + 单元测试 + eslint 全检
npm run test             # Vitest 单元测试（2,100+ 用例）
npm run test:e2e         # Playwright E2E 冒烟测试
npm run eval:gates       # Agent 产品门禁评测
npm run create-admin     # 创建管理员账号
npm run index-docs       # 重建本地文献 RAG 索引
npm run docs:api-index   # 自动刷新 docs/API_INDEX.md
```

---

## 技术文档导航

| 文档 | 内容 |
| :--- | :--- |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | 开源贡献指南、代码规范与 PR 检查清单 |
| [`AGENTS.md`](AGENTS.md) | AI 协作热启动内核与分层文档协议 |
| [`docs/DOMAIN_INDEX.md`](docs/DOMAIN_INDEX.md) | 功能域 → 代码入口地图 |
| [`docs/API_INDEX.md`](docs/API_INDEX.md) | 完整 Route Handler 索引 |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | Prisma 数据模型与增量保存语义 |
| [`docs/domain/writing-pipeline.md`](docs/domain/writing-pipeline.md) | 多代理写作管道与 SSE 事件契约 |
| [`docs/domain/agent.md`](docs/domain/agent.md) | LangGraph Agent 编排与工具门禁 |
| [`docs/KERNEL.md`](docs/KERNEL.md) | Next.js、模型接入与 Python 集成细则 |
| [`SECURITY.md`](SECURITY.md) | 安全漏洞反馈与私有化部署加固建议 |

---

## 开源路线图

- [x] Writer → Verifier → Refiner 多代理写作管道与 SSE 实时进度
- [x] 本地混合 RAG（BM25 + 向量 RRF）与引用真实性硬门禁
- [x] 通用 OpenAI-Compatible 模型接入（支持 OpenAI / OpenRouter / Ollama）
- [x] 一键 Docker Compose 部署与站点品牌环境变量自定义
- [x] 内置示例数据集与一键 `npm run seed:demo`（支持 `SEED_DEMO=1`）
- [x] 顶栏实时中/英 UI 切换（首页/登录/指南/知识库页头）与 GitHub Pages 双语文档站
- [ ] 工作台深层面板英文覆盖与多学科领域预设
- [ ] 社区期刊导出模板与科研绘图插件市场

---

## 参与贡献与开源协议

欢迎提交 Issue、PR、期刊导出模板与科研绘图脚本！提 PR 前请阅读 [`CONTRIBUTING.md`](CONTRIBUTING.md)。

本项目基于 **[MIT License](LICENSE)** 开源。如果 GrainScript 帮到了你的科研工作，欢迎点一个 ⭐ Star！
