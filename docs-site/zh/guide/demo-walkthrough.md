# 示例数据 5 分钟实操指南

GrainScript 在 `examples/demo/` 下内置了开箱即用的轻量示例数据集，无需提前准备 PDF 或实验表格，2 分钟就能完整体验本地 RAG 检索、引用真实性核查、科研绘图与 Agent 工作台。

## 1. 导入内置示例数据

- **Docker 部署**：在 `.env` 中设置 `SEED_DEMO=1`，再执行 `docker compose up -d --build`。
- **本地开发**：在 `npx prisma db push` 后随时运行：

```bash
npm run seed:demo
```

该脚本完全幂等，重复运行不会产生重复数据。

## 2. 会自动写入哪些内容？

| 资源 | 说明 |
| :--- | :--- |
| **示范账号** | `demo@grainscript.dev` / `demo123456`（可用 `DEMO_EMAIL` / `DEMO_PASSWORD` 覆盖） |
| **4 篇示例文献** | 写入 Prisma `KnowledgeFile` + 本地 BM25 索引 `data/index_示例文献.json` |
| **示范研究项目** | `[Demo] 热解温度对生物炭理化性质及 Cd(II) 吸附性能的影响研究`，含引言/结果、4 条真实 DOI 参考文献 `[1]`–`[4]` 及 3 条 `EvidenceClaim` |
| **示例实验表格** | `examples/demo/sample-experiment.csv`（15 行：5 个温度梯度 × 3 次重复） |

## 3. 推荐 5 分钟体验动线

1. **登录账号**：打开 `/login`，输入 `demo@grainscript.dev` / `demo123456`（也可点顶栏 `EN` 体验英文 UI）。
2. **进入示范项目工作台**：点击首页「继续写作」，查看右侧实时论文预览——正文中的 `[1]`–`[4]` 与文末参考文献一一对应且保留完整 DOI。
3. **测试本地文献检索**：打开 `/knowledge`，选择 `示例文献` 分类，分别搜索 `biochar` 或 `热解温度`，验证零 API 费用的本地 BM25 检索响应。
4. **体验科研绘图**：打开 `/plot`，上传 `examples/demo/sample-experiment.csv` 一键生成分组柱状图或折线图。
