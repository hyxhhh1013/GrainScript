# 系统架构与 7 步写作管道

GrainScript 的核心理念不是“单轮生成”，而是用**确定性工程门禁**约束大模型的学术写作边界。

## 7 步可观察证据驱动写作管道

无论是通过 LangGraph Agent 调用 `write_section`，还是手动触发写作管道，全流程都通过 SSE 实时推送进度：

1. **混合 RAG 检索**：BM25 关键词与可选向量余弦相似度通过 RRF 融合，只从你的本地文献库取证。
2. **证据整理（EvidencePack）**：按章节结构聚合相关片段，并绑定实验表格提炼出的 `EvidenceClaim`。
3. **Writer 流式初稿**：内置学术规范 Prompt（控制 Overclaim、区分 Results 与 Discussion）。
4. **独立 Verifier 核查**：由独立核查模型对照原文与实验数字逐条挑错。
5. **Refiner 主编修订**：按审稿清单精准修正，不丢失原有科学论点。
6. **引用真实性硬门禁**：自动剥离越界编号（超出 `[1]..[N]`）并检查文本重叠度溯源。
7. **数据与一致性校验**：跨章节数值核查后，经增量 `PATCH` 路由落库。

## 技术分层

| 层级 | 技术栈 | 职责 |
| :--- | :--- | :--- |
| **前端工作台** | Next.js 16 + React 19 + TipTap + Tailwind v4 | 中英双语 UI、实时论文预览、绘图与文献阅读 |
| **API 与流式推送** | 100+ Route Handlers + SSE + Zod | `src/contracts/` 共享契约、增量保存 |
| **Agent 编排** | LangGraph + 唯一工具注册表 | 工具门禁、人机确认检查点、附件视觉理解 |
| **本地 RAG** | BM25 + Float32 `.emb` 二进制向量 | 低内存流式分类加载、引用原文溯源 |
| **数据持久化** | Prisma + PostgreSQL 16 | 按账号项目隔离、`KnowledgeFile` 书目主源 |
| **科研绘图** | Python `matplotlib` / `scipy` / `pandas` | JSON 注册表驱动科研图表与 XRD/XPS 分析 |
