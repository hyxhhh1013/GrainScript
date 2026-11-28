/**
 * RAG 主张召回与排序质量评测（Recall@1/3/5/10、MRR@10、nDCG@10、延迟分布）。
 * 未设置 RAG_PROP_EVAL=1 时不读取本地索引。
 *
 *   # 纯检索快速消融（跳过 LLM 判段，秒级完成）：
 *   RAG_PROP_EVAL=1 npx tsx scripts/eval/eval-rag-prop.mjs src/__tests__/fixtures/rag-prop-real-queries.json --fast
 *
 *   # 启用远程 Embedding 对比 BM25 vs BM25+向量：
 *   RAG_PROP_EVAL=1 npx tsx scripts/eval/eval-rag-prop.mjs src/__tests__/fixtures/rag-prop-real-queries.json --fast --with-embed
 *
 *   # 端到端写作检索全链路（含 LLM Passage Judge / Rerank）：
 *   RAG_PROP_EVAL=1 npx tsx scripts/eval/eval-rag-prop.mjs src/__tests__/fixtures/rag-prop-real-queries.json
 *
 * 默认 vitest 不跑这条命令。真题库的期望来源必须是人工标的该引文献，不是当时命中。
 */

import "dotenv/config";
import fs from "fs";
import path from "path";
import { parseRagPropQueries } from "../lib/rag-prop-fixtures.mjs";
import { evaluateRagCases } from "../lib/rag-prop-eval.mjs";

if (process.env.RAG_PROP_EVAL !== "1") {
  console.log("未设置 RAG_PROP_EVAL=1，不读取本地索引。");
  process.exit(0);
}

const args = process.argv.slice(2);
const fastMode = args.includes("--fast");
const withEmbed = args.includes("--with-embed") || process.env.RAG_PROP_WITH_API_EMBED === "1";
const file = args.find((a) => !a.startsWith("--"));

if (!file) {
  console.error("用法: RAG_PROP_EVAL=1 npx tsx scripts/eval/eval-rag-prop.mjs <queries.json> [--fast] [--with-embed]");
  process.exit(1);
}

if (!withEmbed) {
  process.env.RAG_EMBEDDING_API_KEY = "";
}

const queries = parseRagPropQueries(JSON.parse(fs.readFileSync(path.resolve(process.cwd(), file), "utf8")));
const cases = [];
const timesMs = [];

if (fastMode) {
  const { localRAG } = await import("../../src/lib/rag.ts");
  for (const row of queries) {
    const t0 = Date.now();
    const queryText = [row.query, row.title].filter(Boolean).join(" ").trim();
    const chunks = await localRAG.search(queryText, {
      limit: 24,
      maxPerSource: 2,
      paperFirst: true,
      paperLimit: 12,
    });
    timesMs.push(Date.now() - t0);
    const rankedSources = [];
    for (const chunk of chunks) {
      const source = path.basename(String(chunk?.metadata?.source || "").replace(/\\/g, "/"));
      if (source && !rankedSources.includes(source)) rankedSources.push(source);
    }
    cases.push({
      query: row.query,
      note: row.note,
      expectSources: row.expectSources,
      rankedSources,
    });
  }
} else {
  const { searchWritingRagChunks } = await import("../../src/services/writing-context.ts");
  for (const row of queries) {
    const t0 = Date.now();
    const searched = await searchWritingRagChunks({
      title: row.title,
      section: row.section,
      context: row.query,
      claims: [row.query],
    });
    timesMs.push(Date.now() - t0);
    const rankedSources = [];
    for (const chunk of searched.chunks) {
      const source = chunk?.metadata?.source;
      if (source && !rankedSources.includes(source)) rankedSources.push(source);
    }
    cases.push({
      query: row.query,
      note: row.note,
      expectSources: row.expectSources,
      rankedSources,
    });
  }
}

const report = evaluateRagCases(cases, timesMs);
console.log(
  JSON.stringify(
    {
      mode: fastMode ? "fast(localRAG.search)" : "full(searchWritingRagChunks)",
      withEmbed,
      ...report,
      note: "期望来源是人工标注。当时的检索命中不是金标。",
    },
    null,
    2,
  ),
);
