<div align="center">

<img src="public/social-preview.png" alt="GrainScript Banner" width="100%" />

# GrainScript (禾书耕文)

**An Open-Source, Evidence-Grounded AI Academic Writing Workbench**

*Local Hybrid RAG · Multi-Agent Verification · Hard Citation Grounding · Scientific Plotting · Journal Export*

[![License: MIT](https://img.shields.io/badge/License-MIT-1a5632.svg)](LICENSE)
[![CI](https://github.com/hyxhhh1013/GrainScript/actions/workflows/ci.yml/badge.svg)](https://github.com/hyxhhh1013/GrainScript/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/Docs-GitHub%20Pages-1a5632.svg)](https://hyxhhh1013.github.io/GrainScript/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black.svg?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6.svg?logo=typescript)](https://www.typescriptlang.org/)
[![Tests](https://img.shields.io/badge/Vitest-2100%2B%20tests-6e9f18.svg?logo=vitest)](package.json)
[![Docker](https://img.shields.io/badge/Docker-Compose%20Ready-2496ed.svg?logo=docker)](docker-compose.yml)
[![PRs Welcome](https://img.shields.io/badge/PRs-Welcome-brightgreen.svg)](CONTRIBUTING.md)

**English** | [简体中文](README.zh-CN.md)

</div>

---

## Why GrainScript?

General-purpose LLMs are notoriously risky for academic writing: they fabricate citations, overclaim experimental results, lose consistency across chapters, and cannot verify statements against your local PDF library.

**GrainScript** is a self-hosted, full-lifecycle research writing workbench designed to enforce **evidence grounding** at every step—from literature indexing and experimental data analysis to multi-agent drafting, independent verification, plagiarism checking, and camera-ready export (SCI / Nature / IEEE / GB/T 7713).

> Originally battle-tested in agricultural & materials science laboratories, GrainScript works out of the box for **any STEM / scientific research discipline**, with customizable site branding and pluggable domain modules.

### GrainScript vs. Generic AI Writing Tools

| Capability | Generic Chat AI | Traditional Word + Zotero | **GrainScript** |
| :--- | :---: | :---: | :---: |
| **Local PDF Hybrid RAG (BM25 + Vector RRF)** | No | Search only | **Built-in** |
| **Hard Citation Grounding (Zero Hallucinated Refs)** | No | Manual | **Automated gate + source trace** |
| **Multi-Agent Writer → Verifier → Refiner Pipeline** | Single pass | No | **7-step observable SSE pipeline** |
| **Experimental CSV/XLSX → Evidence Claims + Plots** | Ad-hoc | External tools | **Integrated Python matplotlib + persistence** |
| **Cross-Section Consistency & Overclaim Scan** | No | Manual | **Automated scan + merge fix** |
| **Self-Hosted & Any OpenAI-Compatible LLM / Ollama** | Cloud lock-in | N/A | **Full privacy & BYO model** |

---

## Visual Preview

| Scientific Plotting & Analysis | Plagiarism & Originality Check |
| :---: | :---: |
| ![Scientific Chart Output](public/presentation/paper-chart-yield.png) | ![Plagiarism Report](public/presentation/plagiarism-report.png) |
| **Two-Column Publication Export** | **XRD / Spectroscopy Analysis** |
| ![Publication Export](public/presentation/paper-title.png) | ![XRD Figure](public/presentation/figures/Fig2_XRD.png) |

---

## Key Features

- **LangGraph Research Agent**: Conversational workbench agent that plans, searches your local library, drafts or refines sections (`write_section`), parses uploaded PDF/DOCX/CSV/XLSX attachments, understands figure images via vision models, and streams live step progress over SSE.
- **7-Step Evidence-Grounded Writing Pipeline**:
  ```mermaid
  flowchart LR
      A[Outline Task / Agent] --> B[Hybrid RAG Retrieval]
      B --> C[EvidencePack Assembly]
      C --> D[Writer Draft - Streaming]
      D --> E[Independent Verifier]
      E --> F[Refiner Revision]
      F --> G[Citation & Data Grounding Gate]
  ```
- **Two Research Modes**:
  - **Review Mode**: Literature-driven synthesis grounded strictly in retrieved `[1]..[N]` sources.
  - **Research Paper Mode**: Data-driven drafting linking uploaded CSV/XLSX tables → `EvidenceClaim` → in-text verification.
- **Full Manuscript Lifecycle (Passport Phase 0–7)**: Topic scoping → outline → drafting → cross-section consistency & overclaim check → 4-dimension peer review (Academic / Argumentation / Structure / Integrity) → local & web plagiarism detection → pre-export hard citation gate → Word / PDF / Markdown export.
- **Scientific Visualization & Specialized Modules**: Built-in Python (`matplotlib`) figure generator (grouped bar, stacked bar, line charts, publication three-line tables) plus optional XRD/XPS peak fitting & phase analysis.
- **Bring Your Own Model (OpenAI-Compatible)**: Works with **DeepSeek**, **OpenAI**, **OpenRouter**, **Zhipu GLM**, **SiliconFlow**, or local **Ollama / vLLM**. Supports independent model routing per agent role (`Writer`, `Verifier`, `Refiner`, `Planner`) and hot-reloaded multi-key rotation in Admin Settings.

---

## Quick Start (3 Steps with Docker)

### 1. Clone & configure environment

```bash
git clone https://github.com/hyxhhh1013/GrainScript.git
cd GrainScript
cp .env.example .env
```

Edit `.env` and set a random `JWT_SECRET` plus **one LLM API key** (DeepSeek, OpenAI, OpenRouter, or local Ollama):

```bash
# Option A: DeepSeek (default)
DEEPSEEK_API_KEY=sk-your-key

# Option B: Any OpenAI-Compatible API (OpenAI / OpenRouter / Ollama / vLLM)
# OPENAI_BASE_URL=https://api.openai.com/v1
# OPENAI_API_KEY=sk-your-key
# OPENAI_MODEL=gpt-4o
```

### 2. Launch with Docker Compose

```bash
docker compose up -d --build
```

> **Tip**:
> - Set `SEED_DEMO=1` in `.env` (or run `npm run seed:demo` locally) to preload a sample research project, 4 indexed literature sources, and [`examples/demo/sample-experiment.csv`](examples/demo/sample-experiment.csv) — login with `demo@grainscript.dev` / `demo123456`.
> - Set `INSTALL_PLAYWRIGHT=true` in `.env` if you also want server-side Chromium bundled inside the container for PDF export.

### 3. Start writing

Open **[http://localhost:3000](http://localhost:3000)** → register an account → upload PDFs or experimental data → start drafting with citations grounded in your own library.

---

## Local Development (Without Docker)

**Prerequisites**: Node.js 20+, PostgreSQL 15+, Python 3.10+ (for matplotlib figures).

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Optional: install Chromium for PDF export
npx playwright install chromium

# 3. Copy env template & configure DATABASE_URL + LLM API key
cp .env.example .env

# 4. Initialize Prisma & PostgreSQL schema
npx prisma generate
npx prisma db push

# 5. Optional: drop PDFs into ./papers and build local RAG index
npm run index-docs

# 6. Start dev server
npm run dev
```

---

## Model & Provider Configuration

GrainScript speaks the standard OpenAI `chat/completions` protocol and lets you assign different models to **Writer** and **Verifier** for genuine cross-model checking:

| Provider | Environment Variables |
| :--- | :--- |
| **DeepSeek (Default)** | `DEEPSEEK_API_KEY`, optional `DEEPSEEK_MODEL` |
| **OpenAI / OpenRouter / SiliconFlow** | `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL` |
| **Local Ollama / vLLM** | `OPENAI_BASE_URL=http://localhost:11434/v1`, `OPENAI_API_KEY=ollama`, `OPENAI_MODEL=qwen2.5:14b` |
| **Independent Verifier / Planner** | `ZHIPU_API_KEY` (or `VERIFIER_BASE_URL`, `VERIFIER_API_KEY`, `VERIFIER_MODEL`) |
| **Custom Branding** | `NEXT_PUBLIC_SITE_NAME`, `NEXT_PUBLIC_ORG_NAME`, `NEXT_PUBLIC_LOGO_URL` |

See [`.env.example`](.env.example) for full options including RAG embeddings, multi-key rotation, concurrency limits, and module toggles.

---

## Tech Stack & Architecture

- **Frontend**: Next.js 16 (App Router + Turbopack), React 19, Tailwind CSS v4, Shadcn UI, TipTap
- **Backend**: Next.js Route Handlers (100+ endpoints), SSE Streaming, Prisma + PostgreSQL
- **Agent & RAG**: LangGraph tool loop, BM25 + Cosine Vector hybrid search with RRF fusion
- **Plotting**: Python `matplotlib` / `numpy` / `pandas` / `scipy` subprocess runner
- **Quality Gates**: TypeScript strict mode, 2,100+ Vitest unit tests, Playwright E2E tests, agent eval suite

```text
src/
├── app/api/              # Route Handlers (writing pipeline, agent SSE, projects, RAG, review, admin)
├── app/workbench/        # Main academic writing workbench
├── components/shared/    # Agent panel, writing panel, citation & review UI
├── contracts/            # Shared TypeScript contracts (SSE, Agent, Project)
├── lib/
│   ├── agent/            # LangGraph orchestration, tool registry & hard gates
│   ├── prompts/          # Modular academic writing & verification prompts
│   ├── rag.ts / ai.ts    # Hybrid RAG engine & OpenAI-compatible AI client
│   └── site-config.ts    # Configurable site branding & metadata
└── services/             # Typed frontend API client layer
scripts/                  # PDF indexer, Python chart registry, API index generator
prisma/                   # PostgreSQL schema
```

---

## Documentation

| Document | Purpose |
| :--- | :--- |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Contribution guide, code style, and PR checklist |
| [`AGENTS.md`](AGENTS.md) | AI-assisted coding invariants and layered doc protocol |
| [`docs/DOMAIN_INDEX.md`](docs/DOMAIN_INDEX.md) | Feature-to-code navigation map |
| [`docs/API_INDEX.md`](docs/API_INDEX.md) | Complete Route Handler index (`npm run docs:api-index`) |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | Prisma data model & incremental PATCH save semantics |
| [`docs/domain/writing-pipeline.md`](docs/domain/writing-pipeline.md) | Multi-agent writing pipeline & SSE contract |
| [`docs/domain/agent.md`](docs/domain/agent.md) | LangGraph agent orchestration & tool gates |
| [`docs/KERNEL.md`](docs/KERNEL.md) | Next.js, AI provider, and Python integration details |
| [`SECURITY.md`](SECURITY.md) | Vulnerability reporting & self-hosting hardening |

---

## Roadmap

- [x] Multi-agent Writer → Verifier → Refiner pipeline with SSE progress
- [x] Local hybrid RAG (BM25 + vector RRF) & citation grounding hard gate
- [x] Generic OpenAI-compatible provider support (OpenAI / OpenRouter / Ollama)
- [x] One-command Docker Compose deployment & configurable branding
- [x] Built-in sample dataset & one-click `npm run seed:demo` (`SEED_DEMO=1`)
- [x] Live ZH/EN UI language switcher (Home, Auth, Guide, Knowledge header) & bilingual GitHub Pages docs site
- [ ] Deep English localization across workbench sub-panels & discipline presets
- [ ] Community journal export templates & chart plugin marketplace

---

## Contributing & License

Contributions, bug reports, journal templates, and new chart presets are warmly welcomed! Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a pull request.

Released under the **[MIT License](LICENSE)**. If GrainScript helps your research, please consider giving the repository a ⭐!
