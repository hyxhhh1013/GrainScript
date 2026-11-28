# Demo Dataset Walkthrough

GrainScript includes a self-contained demo dataset under `examples/demo/` so you can test local RAG search, citation grounding, scientific plotting, and the Agent workbench in under 2 minutes—without preparing your own PDFs first.

## 1. Load the Demo Dataset

- **With Docker**: set `SEED_DEMO=1` in `.env` before running `docker compose up -d --build`.
- **Local Node.js**: run the idempotent seed script anytime after `npx prisma db push`:

```bash
npm run seed:demo
```

Running `npm run seed:demo` multiple times is completely safe and idempotent.

## 2. What Gets Seeded

| Asset | Details |
| :--- | :--- |
| **Demo Account** | `demo@grainscript.dev` / `demo123456` (override with `DEMO_EMAIL` / `DEMO_PASSWORD`) |
| **Sample Literature** | 4 structured research papers in `KnowledgeFile` + BM25 index `data/index_示例文献.json` |
| **Sample Manuscript** | `[Demo] 热解温度对生物炭理化性质及 Cd(II) 吸附性能的影响研究` with `Introduction`, `Results`, 4 bound references `[1]`–`[4]`, and 3 `EvidenceClaim`s |
| **Sample Experiment CSV** | `examples/demo/sample-experiment.csv` (15 rows: 5 temperatures × 3 replicates) |

## 3. Recommended 5-Minute Tour

1. **Switch to English UI**: Click **`EN`** in the top navigation bar (or visit `http://localhost:3000?lang=en`).
2. **Sign in**: Visit `/login` with `demo@grainscript.dev` / `demo123456`.
3. **Inspect the Workbench**: Click **Continue Writing** on the demo project card. Check the live manuscript preview on the right—every inline citation `[1]`–`[4]` matches a real DOI-bearing bibliography entry.
4. **Search the Local Library**: Open `/knowledge`, select the `示例文献` category, and search `biochar` or `热解温度` to test instant zero-API BM25 retrieval.
5. **Plot Experimental Data**: Open `/plot` and upload `examples/demo/sample-experiment.csv` to render grouped bar or line charts with Python `matplotlib`.
