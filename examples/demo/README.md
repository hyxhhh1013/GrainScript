# GrainScript Demo Dataset

This directory provides a lightweight, self-contained demo dataset so new users can explore GrainScript's full workflow immediately without collecting PDFs or preparing spreadsheets first:

- [`sample-experiment.csv`](sample-experiment.csv): 15-row multi-temperature pyrolysis experiment dataset (300–700 °C × 3 replicates) ready for scientific plotting and `EvidenceClaim` extraction.
- [`sample-knowledge.json`](sample-knowledge.json): 4 structured sample literature entries + RAG chunks used to populate Prisma `KnowledgeFile` and `data/index_示例文献.json` for instant BM25 search & citation grounding.

## Usage

```bash
npm run seed:demo
```

Or enable automatic seeding in Docker Compose by setting `SEED_DEMO=1` in `.env`.

Default demo login credentials (customizable via `DEMO_EMAIL` / `DEMO_PASSWORD`):
- **Email**: `demo@grainscript.dev`
- **Password**: `demo123456`
