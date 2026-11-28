# 常见问题与排坑（FAQ）

## 不配置 Embedding API Key 能跑 RAG 检索吗？

**可以。** 当未配置 `RAG_EMBEDDINGS_URL` / `RAG_EMBEDDING_API_KEY` 时，GrainScript 会自动降级为内置的 **BM25 关键词混合检索**，建索引与文献检索均可完全离线工作。

## Docker 容器里的 GrainScript 怎么连宿主机上的 Ollama？

容器内的 `localhost` 指向容器自身。请将 `.env` 中的 `OPENAI_BASE_URL` 指向 Docker 宿主机网桥：

```bash
OPENAI_BASE_URL=http://host.docker.internal:11434/v1
OPENAI_API_KEY=ollama
OPENAI_MODEL=qwen2.5:14b
```

Linux 宿主机如未自动解析 `host.docker.internal`，可在 `docker-compose.yml` 为 `app` 服务加上 `extra_hosts: ["host.docker.internal:host-gateway"]`。

## Docker 环境为什么提示服务端 PDF 导出不可用？

为了保持默认镜像精简快速构建，Dockerfile 默认不预装 Chromium。在 `.env` 中加入：

```bash
INSTALL_PLAYWRIGHT=true
```

然后重新执行 `docker compose up -d --build` 即可启用服务端 PDF 导出。Word（`.docx`）和 Markdown（`.md`）导出始终无需 Chromium。

## 本地 PostgreSQL 端口冲突（5432 vs 5433）怎么办？

- `docker-compose.yml` 默认映射标准端口 **`5432`**；
- 若本机已有其他 PostgreSQL 占用 5432，可在 `.env` 中设置 `POSTGRES_PORT=5433` 并同步修改 `DATABASE_URL`。

## 如何切换中/英文界面？

点击顶栏右上角带地球图标的 **`EN / 中文`** 按钮即可实时切换并保存在浏览器 `localStorage` 中；也支持通过 `?lang=en` URL 参数直达英文界面。

## 自部署推荐什么服务器配置？

- **最低配置**：2 核 4 GB 内存（设置 `WRITING_MAX_CONCURRENT=1` 即可流畅运行）；
- **课题组推荐（5–20 人）**：4 核 8 GB 内存（保持 `WRITING_MAX_CONCURRENT=2`、`WRITING_DEFAULT_MODE=fast`、`RAG_STREAM_CATEGORIES=1`）。
