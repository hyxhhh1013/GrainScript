---
layout: home

hero:
  name: GrainScript
  text: Evidence-Grounded AI Academic Writing Workbench
  tagline: Local Hybrid RAG · Multi-Agent Verification (Writer → Verifier → Refiner) · Hard Citation Grounding · Python Scientific Plotting · MIT License
  image:
    src: /social-preview.png
    alt: GrainScript Preview Banner
  actions:
    - theme: brand
      text: Quick Start (Docker)
      link: /guide/quick-start
    - theme: alt
      text: Demo Walkthrough
      link: /guide/demo-walkthrough
    - theme: alt
      text: View on GitHub
      link: https://github.com/hyxhhh1013/GrainScript

features:
  - icon: 📚
    title: Local Hybrid RAG (BM25 + Vector RRF)
    details: Index your private PDF library locally. Every generated citation [1]..[N] stays bounded to real retrieved excerpts—zero fabricated DOIs.
  - icon: 🛡️
    title: 7-Step Multi-Agent Verification
    details: Observable SSE pipeline separating Writer, Independent Verifier, and Refiner to catch overclaiming, logic gaps, and unsupported claims.
  - icon: 🤖
    title: Bring Your Own Model & Local Ollama
    details: Standard OpenAI-compatible protocol supporting DeepSeek, OpenAI, OpenRouter, Zhipu GLM, SiliconFlow, and self-hosted Ollama / vLLM.
  - icon: 📊
    title: Data-to-Figure-to-Manuscript
    details: Upload experimental CSV/XLSX tables to extract EvidenceClaims, plot publication figures with Python matplotlib, and verify numbers in prose.
  - icon: 🔍
    title: 4D Review & Plagiarism Guardrails
    details: Cross-section consistency scan, 4-dimension peer review, multi-source plagiarism detection, and a pre-export citation hard gate.
  - icon: 📄
    title: Multi-Template Journal Export
    details: Export camera-ready manuscripts in Word, PDF, or Markdown using SCI, Nature, IEEE, and GB/T 7713 templates—plus built-in ZH/EN UI switching.
---

<div class="gs-showcase-section">

## Visual Output Showcase

<p class="gs-showcase-lead">Real manuscript exports, Python matplotlib plots, spectroscopy figures, and originality checks produced with GrainScript.</p>

<div class="gs-showcase-grid">
  <div class="gs-showcase-card">
    <img src="/showcase/paper-title.png" alt="Two-column publication manuscript export" loading="lazy" />
    <div class="gs-showcase-caption">
      <strong>Two-Column Journal Export</strong>
      <span>SCI / IEEE / Nature / GB/T 7713 export with verified in-text citations</span>
    </div>
  </div>
  <div class="gs-showcase-card">
    <img src="/showcase/paper-chart-yield.png" alt="Python scientific chart output" loading="lazy" />
    <div class="gs-showcase-caption">
      <strong>Python Scientific Plotting</strong>
      <span>CSV/XLSX to publication-grade matplotlib charts & statistical tables</span>
    </div>
  </div>
  <div class="gs-showcase-card">
    <img src="/showcase/plagiarism-report.png" alt="Plagiarism check report" loading="lazy" />
    <div class="gs-showcase-caption">
      <strong>Originality & Plagiarism Guardrails</strong>
      <span>Local + cross-project similarity checks with targeted rewrite suggestions</span>
    </div>
  </div>
  <div class="gs-showcase-card">
    <img src="/showcase/fig2-xrd.png" alt="XRD spectroscopy analysis chart" loading="lazy" />
    <div class="gs-showcase-caption">
      <strong>Optional Spectroscopy & XRD Module</strong>
      <span>Multi-spectrum overlay, peak fitting, and Scherrer sizing</span>
    </div>
  </div>
</div>

## GrainScript vs. Generic AI Writing Tools

| Capability | Generic Chat AI | Word + Reference Manager | **GrainScript** |
| :--- | :---: | :---: | :---: |
| **Local PDF Hybrid RAG (BM25 + Vector RRF)** | No | Search only | **Built-in** |
| **Hard Citation Grounding (Zero Hallucinated DOIs)** | No | Manual | **Automated gate + source trace** |
| **Independent Writer → Verifier → Refiner Pipeline** | Single pass | No | **7-step observable SSE pipeline** |
| **CSV/XLSX → EvidenceClaim + Python Figures** | Ad-hoc | External tools | **Integrated & persisted** |
| **Self-Hosted + OpenAI / DeepSeek / Ollama** | Cloud lock-in | N/A | **100% self-hosted & BYO model** |

## Try Locally in 3 Commands

```bash
git clone https://github.com/hyxhhh1013/GrainScript.git && cd GrainScript
cp .env.example .env   # Add one LLM API key & set SEED_DEMO=1
docker compose up -d --build
```

Then open `http://localhost:3000?lang=en` and sign in with `demo@grainscript.dev` / `demo123456`.

</div>
