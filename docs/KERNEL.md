# 技术内核（L4 冷文档）

> 热规则见根目录 [`AGENTS.md`](../AGENTS.md)。本文档放实现细则，避免塞进 AGENTS。

## Next.js 16

- App Router + Turbopack；**勿按旧版 Next 训练数据猜 API**。
- 迁移前读 `node_modules/next/dist/docs/` 中相关指南。
- 认证/限流在 `src/proxy.ts`，由 `src/middleware.ts` 导出 `proxy()`。

## 认证

- JWT（`jose` + `bcryptjs`），HTTP-only cookie。
- 业务 API 通过 proxy 注入 `x-user-id`；Route Handler 读取该 header（见 ENG-PR-001）。
- Admin：`requireAdmin()`，所有 `/api/admin/*` 开头校验。

## API 入参

- 写操作统一 `validateBody(schema, body)`（`@/lib/api-validate`）。
- Schema 定义在 `@/lib/validations`；已接入列表见 [`API_INDEX.md`](./API_INDEX.md)。
- FormData 内 JSON 字段用 `parseOptionalJsonConfig`。

## AI 调用

- 入口：`src/lib/ai.ts` 的 `callAI` / `callAINonStreaming` / `streamAIResponse`；请求体由 `buildChatCompletionsBody` 组装。
- Provider 配置：`src/lib/models.ts`（DeepSeek / 主模型、Zhipu / 独立核查模型、视觉模型）。
- **OpenAI-Compatible 通用端点**：支持通过 `OPENAI_BASE_URL` / `LLM_BASE_URL` / `DEEPSEEK_BASE_URL`、`VERIFIER_BASE_URL` / `ZHIPU_BASE_URL`、`VISION_BASE_URL` 指向任意 OpenAI 兼容 API（OpenAI、OpenRouter、Ollama、vLLM 等），`normalizeChatCompletionsUrl()` 自动补全 `/chat/completions`。
- **视觉**：`callAI({ provider: "vision" })` 默认走 `deepseek-v4-flash-vision-exp`（Admin 键 `DEEPSEEK_VISION_MODEL`，可由 `VISION_MODEL` / `VISION_BASE_URL` / `VISION_API_KEY` 覆盖），未单独配置时复用主模型 Key。图片只放 user 消息。
- **DeepSeek V4 thinking**：默认开启。请求一旦带 `tools`，上游要求历史 assistant 原样回传 `reasoning_content`，否则 400。Agent 历史是合成的（Plan / compact / 工具结果当 user），无法回传，故 **仅对 DeepSeek 官方端点（`isDeepSeekOfficialEndpoint`）附带 `thinking: { type: "disabled" }`**；非 DeepSeek 通用兼容端点省略该专有字段以避免 400。无 tools 的 Writer/审查单轮仍走默认 thinking。流式只取 `delta.content`，不把思维链拼进正文。
- 品牌与站点元数据：`src/lib/site-config.ts` 读取 `NEXT_PUBLIC_SITE_NAME`、`NEXT_PUBLIC_ORG_NAME`、`NEXT_PUBLIC_LOGO_URL` 等环境变量；前端中/英双语切换由 `src/lib/i18n.tsx`（`I18nProvider` + `LanguageToggle`）提供，支持 `?lang=en` 与 `localStorage` 持久化。
- Prompt 出口：`src/lib/prompts.ts` 及 `src/lib/prompts/*.ts`。
- Admin Key：`SystemSetting` AES 存储，`getApiKeyFromSettings()` 30s TTL。
- 流式接口：`Content-Type: text/event-stream`，事件形状见 `src/contracts/sse.ts`。
- 用量：`usage-log.ts` 内存环（待 ENG-PR-040 持久化）。

## Python 子进程

- 环境变量 `PYTHON_CMD`（禁止硬编码 `python` 路径）。
- 图表：`scripts/charts/` + `registry.json`。
- 典型路由：`/api/chart`、`/api/table`、`/api/xrd/*`、`/api/flow-diagram`、`/api/mol-diagram`。

## 质量闸门

```bash
npm run check    # tsc + vitest + lint
npm run build    # 发布前
```

- pre-commit：至少 `tsc --noEmit`。
- Windows Vitest：`pool=threads`（避免 forks 问题）。

## 环境变量

- 敏感项仅 `.env.local`，勿提交仓库。
- 参考 `.env.example`（ENG-PR-004 待补全）。

## 部署（备忘）

- 开源一键部署：根目录 `Dockerfile` + `docker-compose.yml`（PostgreSQL 16 + Standalone Next.js + Python 绘图环境 + `docker/entrypoint.sh` 启动自动 `prisma db push`，支持 `SEED_DEMO=1` 自动运行 `scripts/seed-demo.mjs` 灌入 `examples/demo/` 示例数据）。
- 仓库：`https://github.com/hyxhhh1013/GrainScript`
- 生产 VPS 与 RAG 迁移步骤见 `DEPLOY.md`、`docs/rag-index-refactor.md`。
