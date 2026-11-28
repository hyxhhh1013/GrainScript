# FAQ & Troubleshooting

## Can I run GrainScript without any embedding API key?

**Yes.** If `RAG_EMBEDDINGS_URL` / `RAG_EMBEDDING_API_KEY` are not configured, GrainScript automatically falls back to its built-in **BM25 keyword retrieval engine**—indexing and searching still work completely offline.

## How do I connect GrainScript in Docker to Ollama on my host machine?

Inside a Docker container, `localhost` refers to the container itself. Point `OPENAI_BASE_URL` to Docker's host bridge instead:

```bash
OPENAI_BASE_URL=http://host.docker.internal:11434/v1
OPENAI_API_KEY=ollama
OPENAI_MODEL=qwen2.5:14b
```

On Linux hosts, ensure `extra_hosts: ["host.docker.internal:host-gateway"]` is set in `docker-compose.yml` or bind Ollama to your Docker bridge IP.

## Why did server-side PDF export fail in Docker?

To keep the default Docker image fast and lightweight, Chromium is optional during image build. Enable it by setting `INSTALL_PLAYWRIGHT=true` in `.env` and rebuilding:

```bash
docker compose up -d --build
```

Word (`.docx`) and Markdown (`.md`) exports always work without Chromium.

## Why does my local PostgreSQL port differ (`5432` vs `5433`)?

- `docker-compose.yml` uses the standard PostgreSQL port **`5432`** by default.
- If you already run another PostgreSQL instance on `5432`, set `POSTGRES_PORT=5433` in `.env` and update `DATABASE_URL` accordingly.

## How do I switch the web UI between Chinese and English?

Click the **`EN` / `中文`** globe toggle button in the top navigation bar. Your preference is saved in `localStorage`. You can also link directly to the English UI via `?lang=en`.

## What server specs do I need for self-hosting?

- **Minimum**: 2 vCPU, 4 GB RAM (works smoothly with `WRITING_MAX_CONCURRENT=1` and BM25 RAG).
- **Recommended for a lab team (5–20 users)**: 4 vCPU, 8 GB RAM (`WRITING_MAX_CONCURRENT=2`, `WRITING_DEFAULT_MODE=fast`, `RAG_STREAM_CATEGORIES=1`).
