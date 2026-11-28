---
layout: home

hero:
  name: 禾书耕文
  text: 开源、证据驱动的科研论文 AI 写作工作台
  tagline: 本地混合 RAG · 多代理核查（Writer → Verifier → Refiner）· 引用真实性硬门禁 · Python 科研绘图 · MIT 开源协议
  image:
    src: /social-preview.png
    alt: GrainScript 预览头图
  actions:
    - theme: brand
      text: 3 步快速启动
      link: /zh/guide/quick-start
    - theme: alt
      text: 示例数据实操
      link: /zh/guide/demo-walkthrough
    - theme: alt
      text: 前往 GitHub
      link: https://github.com/hyxhhh1013/GrainScript

features:
  - icon: 📚
    title: 本地混合 RAG（BM25 + 向量 RRF）
    details: 私有 PDF 文献库本地建库检索，所有生成引用严格落在真实检索片段 [1]..[N] 内，拒绝编造 DOI。
  - icon: 🛡️
    title: 7 步可观察多代理核查管道
    details: 将 Writer、独立 Verifier 与 Refiner 解耦协作，实时 SSE 推送进度，及时拦截过度推论与逻辑矛盾。
  - icon: 🤖
    title: 任意 OpenAI-Compatible 与本地 Ollama
    details: 原生支持 DeepSeek、OpenAI、OpenRouter、智谱 GLM、硅基流动及本地 Ollama / vLLM，支持按角色路由不同模型。
  - icon: 📊
    title: 实验数据 → 科研绘图 → 论文正文闭环
    details: 上传 CSV/XLSX 自动提炼 EvidenceClaim，内置 Python matplotlib 科研绘图并在写作阶段核验数值一致性。
  - icon: 🔍
    title: 四维度论文审查与查重门禁
    details: 跨章节一致性扫描、四维度结构化审查、多源查重改写建议及导出前引用真实性硬检。
  - icon: 📄
    title: 多期刊模板导出与中英双语 UI
    details: 支持 SCI / Nature / IEEE / GB/T 7713 导出（Word / PDF / Markdown），界面支持顶栏一键中/英切换。
---

<div class="gs-showcase-section">

## 实景产出展示

<p class="gs-showcase-lead">以下均为 GrainScript 真实生成的双栏论文排版、科研图表、谱图分析与第三方查重样例。</p>

<div class="gs-showcase-grid">
  <div class="gs-showcase-card">
    <img src="/showcase/paper-title.png" alt="双栏期刊论文导出效果" loading="lazy" />
    <div class="gs-showcase-caption">
      <strong>期刊双栏论文一键导出</strong>
      <span>支持 SCI / IEEE / Nature / GB/T 7713 格式，导出前自动过引用硬门禁</span>
    </div>
  </div>
  <div class="gs-showcase-card">
    <img src="/showcase/paper-chart-yield.png" alt="Python 科研数据绘图产出" loading="lazy" />
    <div class="gs-showcase-caption">
      <strong>Python 科研绘图引擎</strong>
      <span>上传 CSV/XLSX 一键出期刊级柱状图、折线图与三线表</span>
    </div>
  </div>
  <div class="gs-showcase-card">
    <img src="/showcase/plagiarism-report.png" alt="第三方查重检测报告" loading="lazy" />
    <div class="gs-showcase-caption">
      <strong>查重与原创性保障</strong>
      <span>本地库 + 跨项目查重与 AI 改写建议，提前消除重复率隐患</span>
    </div>
  </div>
  <div class="gs-showcase-card">
    <img src="/showcase/fig2-xrd.png" alt="XRD 衍射谱图分析" loading="lazy" />
    <div class="gs-showcase-caption">
      <strong>可选 XRD / 光谱分析模块</strong>
      <span>支持多谱叠加、寻峰拟合、Scherrer 晶粒尺寸计算与 XPS 分峰</span>
    </div>
  </div>
</div>

## 与常见写作方案的对比

| 能力 | 通用 Chat AI | 传统 Word + Zotero | **GrainScript** |
| :--- | :---: | :---: | :---: |
| **本地 PDF 混合检索（BM25 + 向量 RRF）** | 不支持 | 仅文献检索 | **内置引擎** |
| **引用真实性校验（拒绝编造文献）** | 易产生幻觉 | 人工核对 | **越界拦截 + 原文溯源门禁** |
| **多代理独立核查（Writer → Verifier → Refiner）** | 单轮生成 | 不支持 | **7 步可观察 SSE 管道** |
| **实验 CSV/XLSX → 证据主张 + 科研绘图** | 临时脚本 | 需切多款软件 | **一体化集成与持久化** |
| **完全私有化 + 任意 OpenAI / Ollama** | 云端绑定 | 不适用 | **完全私有化，自由路由模型** |

## 3 行命令本地立即体验

```bash
git clone https://github.com/hyxhhh1013/GrainScript.git && cd GrainScript
cp .env.example .env   # 填入 1 个模型 Key 并设置 SEED_DEMO=1
docker compose up -d --build
```

打开 `http://localhost:3000`，使用示范账号 `demo@grainscript.dev` / `demo123456` 即可立即体验！

</div>
