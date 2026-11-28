# Quick Start

Get GrainScript running locally in under 3 minutes with Docker Compose—complete with PostgreSQL 16, Python scientific plotting, and an optional preloaded demo dataset.

## Option 1: Docker Compose (Recommended)

### 1. Clone and configure `.env`

```bash
git clone https://github.com/hyxhhh1013/GrainScript.git
cd GrainScript
cp .env.example .env
```

Edit `.env` and configure:
- A random `JWT_SECRET`
- **One** LLM API key (DeepSeek, OpenAI, OpenRouter, or local Ollama)
- Optional: set `SEED_DEMO=1` to preload 4 indexed papers, a demo research project, and a sample experimental CSV

```bash
JWT_SECRET=replace-with-a-32-byte-random-hex-string
DEEPSEEK_API_KEY=sk-your-key
SEED_DEMO=1
```

### 2. Start services

```bash
docker compose up -d --build
```

> Want server-side Chromium PDF export inside Docker? Set `INSTALL_PLAYWRIGHT=true` in `.env` before building.

### 3. Open the workbench

Visit **[http://localhost:3000](http://localhost:3000)**.

- Click **`EN`** in the top navigation bar (or open `http://localhost:3000?lang=en`) to switch the interface to English.
- If `SEED_DEMO=1` is enabled, sign in with `demo@grainscript.dev` / `demo123456` to inspect the preloaded manuscript and search the sample library immediately.

---

## Option 2: Local Node.js Development

**Prerequisites**: Node.js 22+, PostgreSQL 15+, Python 3.10+ (`matplotlib`, `numpy`, `pandas`, `scipy`, `openpyxl`).

```bash
npm install --legacy-peer-deps
cp .env.example .env
npx prisma generate
npx prisma db push

# Optional: preload sample papers + demo project
npm run seed:demo

# Start development server
npm run dev
```

## Indexing Your Own PDF Library

1. Upload PDFs directly from `/knowledge` in the web UI, **or**
2. Place PDF files under `./papers/<category>/` and run:

```bash
npm run index-docs
```
