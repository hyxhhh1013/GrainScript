# Architecture & Writing Pipeline

GrainScript is designed around **deterministic guardrails** rather than unconstrained single-pass generation.

## 7-Step Evidence-Grounded Pipeline

Every section drafting call (whether triggered from the LangGraph Agent or the manual pipeline UI) streams live progress over Server-Sent Events (SSE):

1. **Hybrid RAG Retrieval**: Combines BM25 keyword scoring and optional vector cosine similarity via Reciprocal Rank Fusion (RRF) over your local PDF library.
2. **EvidencePack Assembly**: Extracts section-relevant excerpts and binds structured `EvidenceClaim` rows from uploaded CSV/XLSX tables.
3. **Writer (Streaming)**: Drafts the target IMRaD section under encoded academic writing constraints (no overclaiming, Results/Discussion separation).
4. **Independent Verifier**: Cross-checks draft claims against retrieved source passages and experimental tables using a separate model role.
5. **Refiner**: Applies targeted fixes from the Verifier critique while preserving core scientific arguments.
6. **Citation Grounding Gate**: Strips or flags any citation index outside the retrieved `[1]..[N]` set and checks source overlap.
7. **Data & Consistency Audit**: Verifies numerical consistency across sections before persistence via incremental `PATCH` routes.

## System Layers

| Layer | Technology | Responsibility |
| :--- | :--- | :--- |
| **UI & Workbench** | Next.js 16 (App Router) + React 19 + TipTap + Tailwind v4 | Bilingual (`ZH`/`EN`) workbench, live paper preview, plotting studio |
| **API & Streaming** | 100+ Next.js Route Handlers + SSE + Zod | Typed contracts (`src/contracts/`), incremental project saves |
| **Agent Runtime** | LangGraph + Tool Registry (`src/lib/agent/`) | Tool gating, human-in-the-loop checkpoints, attachment vision |
| **RAG Engine** | BM25 + Float32 `.emb` binary store (`src/lib/rag.ts`) | Low-memory category streaming, citation provenance |
| **Persistence** | Prisma + PostgreSQL 16 | Per-user project isolation, `KnowledgeFile` bibliographic source of truth |
| **Scientific Plotting** | Python `matplotlib` / `scipy` / `pandas` | Registry-driven publication charts & XRD/XPS analysis |
