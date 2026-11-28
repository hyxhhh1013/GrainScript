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
      text: 多模型与 Ollama
      link: /zh/guide/models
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
