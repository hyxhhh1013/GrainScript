# Contributing & Extending GrainScript

Contributions are warmly welcomed under the **MIT License**! Whether you want to add a new journal export template, register a scientific matplotlib chart preset, or expand English UI localization, this guide covers the fastest entry points.

## Local Verification Gate

Before opening a pull request, make sure the full CI check passes locally:

```bash
npm run check
```

This runs:
1. `npm run typecheck` (`tsc --noEmit`)
2. `npm run test` (2,100+ Vitest unit tests)
3. `npm run lint:src` (ESLint across `src/`)

## High-Impact Extension Points

### 1. Add a New Scientific Chart Type
Chart definitions are driven by a single registry at `scripts/charts/registry.json` paired with Python `matplotlib` scripts under `scripts/charts/`. Registering a new preset makes it discoverable across the plotting studio and Agent tools.

### 2. Expand UI Localization (i18n)
All bilingual UI strings live in `src/lib/i18n.tsx` (`I18N_MESSAGES.zh` & `I18N_MESSAGES.en`). A unit test (`src/__tests__/lib/i18n.test.ts`) automatically guarantees strict key symmetry between languages.

### 3. Add an Agent Tool
All LangGraph Agent tools are mounted in a single place: `src/lib/agent/tools/registry.ts`. Add your typed tool definition there rather than modifying the orchestration loop.

### 4. Architectural Conventions
- **No `any` in TypeScript**: Share types via `src/contracts/`.
- **API calls from UI**: Route through `src/services/` instead of raw `fetch('/api/...')` inside React components.
- **Incremental project saves**: Sections, references, and analysis results use incremental `PATCH` routes.

See [`CONTRIBUTING.md`](https://github.com/hyxhhh1013/GrainScript/blob/main/CONTRIBUTING.md) and [`AGENTS.md`](https://github.com/hyxhhh1013/GrainScript/blob/main/AGENTS.md) for full details.
