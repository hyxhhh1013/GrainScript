# Contributing to GrainScript

Thank you for your interest in contributing to **GrainScript**! Whether you are fixing a bug, improving documentation, adding a journal export template, or introducing a new chart type, your help is welcome.

## Getting Started

1. Fork the repository and clone it locally.
2. Copy `.env.example` to `.env` and configure a PostgreSQL database and at least one OpenAI-compatible LLM API key.
3. Install dependencies and initialize the database:
   ```bash
   npm install --legacy-peer-deps
   npx prisma generate
   npx prisma db push
   npm run dev
   ```

## Architecture & Conventions

Before making significant changes, please skim the layered documentation:
- [`AGENTS.md`](AGENTS.md) — Core invariants, coding rules, and completion checklist
- [`docs/DOMAIN_INDEX.md`](docs/DOMAIN_INDEX.md) — Feature-to-code entry map
- [`docs/API_INDEX.md`](docs/API_INDEX.md) — Route Handler reference
- [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) — Prisma schema and incremental save semantics

Key project conventions:
- **No `any` in TypeScript**: Share request/response shapes via `src/contracts/`.
- **API calls from UI**: Route through `src/services/` rather than bare `fetch('/api/...')` in components.
- **Incremental project saves**: Sections, references, and analysis results use incremental `PATCH` endpoints.
- **Keep docs in sync**: If you change API routes, run `npm run docs:api-index` and update affected docs in `docs/` in the same PR.

## Pull Request Checklist

1. Run local verification before pushing:
   ```bash
   npm run check
   ```
   (`npm run typecheck && npm run test && npm run lint:src`)
2. Keep PRs focused on a single bug fix or feature.
3. Use clear commit messages (e.g., `feat(writing): support custom OpenAI base URL`, `fix(rag): handle empty PDF pages`).
4. Include screenshots or GIFs for UI changes.

## High-Impact Contribution Ideas

- **Journal & citation templates**: Add export styles in `src/lib/` for additional journals/conferences.
- **Scientific chart presets**: Register new matplotlib figure generators in `scripts/charts/registry.json`.
- **Internationalization (i18n)**: Help translate UI strings into English and other languages.
- **Domain profiles**: Add discipline-specific prompts and verification rubrics (materials science, biology, chemistry, computer science, etc.).
