/**
 * PROP-03 — 主张召回基线评测（recall@10）。
 *
 * 未设置 RAG_PROP_EVAL=1 时不读取本地索引，直接退出。
 *
 *   RAG_PROP_EVAL=1 npx tsx scripts/eval-rag-prop.mjs src/__tests__/fixtures/rag-prop-real-queries.json
 */

import "dotenv/config";
import fs from "fs";
import path from "path";
import { parseRagPropQueries } from "./lib/rag-prop-fixtures.mjs";
import { evaluateRagCases, firstHitRank } from "./lib/rag-prop-eval.mjs";

async function main() {
  if (process.env.RAG_PROP_EVAL !== "1") {
    console.log("跳过：未设置 RAG_PROP_EVAL=1，不读取本地索引。");
    return;
  }

  const args = process.argv.slice(2);
  const withEmbed = args.includes("--with-embed") || process.env.RAG_PROP_WITH_API_EMBED === "1";
  const argPath = args.find((a) => !a.startsWith("--")) || "src/__tests__/fixtures/rag-prop-queries.json";
  const resolved = path.resolve(process.cwd(), argPath);
  const raw = JSON.parse(fs.readFileSync(resolved, "utf8"));
  const queries = parseRagPropQueries(raw);

  // 离线基线评测不强依赖远程 Embedding API（加 --with-embed 或 RAG_PROP_WITH_API_EMBED=1 开启向量）
  if (!withEmbed) {
    process.env.RAG_EMBEDDING_API_KEY = "";
    process.env.DEEPSEEK_API_KEY = "";
  }

  const { localRAG } = await import("../src/lib/rag.ts");
  const cases = [];
  const timesMs = [];

  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    const t0 = Date.now();
    const queryText = [q.query, q.title].filter(Boolean).join(" ").trim();
    const chunks = await localRAG.search(queryText, {
      limit: 24,
      maxPerSource: 2,
      paperFirst: true,
      paperLimit: 12,
    });
    const ms = Date.now() - t0;
    timesMs.push(ms);
    const rankedSources = [];
    const seen = new Set();
    for (const c of chunks) {
      const src = path.basename(String(c.metadata?.source || "").replace(/\\/g, "/"));
      if (src && !seen.has(src)) {
        seen.add(src);
        rankedSources.push(src);
      }
    }
    const rank = firstHitRank(q.expectSources, rankedSources, 10);
    const hit = rank > 0;
    cases.push({
      index: i + 1,
      query: q.query,
      note: q.note,
      title: q.title,
      section: q.section,
      expectSources: q.expectSources,
      rankedSources: rankedSources.slice(0, 10),
      hit,
      rank,
    });
    const tag = hit ? `✓ #${String(rank).padEnd(2)}` : "✗ MISS";
    console.log(
      `[${String(i + 1).padStart(2, "0")}/${queries.length}] ${tag} (${String(ms).padStart(4)}ms) | ${q.query.slice(0, 38)} -> ${rankedSources[0] || "none"}`,
    );
  }

  const report = evaluateRagCases(cases, timesMs);
  console.log(
    `\n=== RAG-PROP (${withEmbed ? "BM25+Vec" : "BM25"}): R@1=${(report.recallAt1 * 100).toFixed(1)}% R@3=${(report.recallAt3 * 100).toFixed(1)}% R@5=${(report.recallAt5 * 100).toFixed(1)}% R@10=${(report.recallAt10 * 100).toFixed(1)}% | MRR@10=${report.mrrAt10} nDCG@10=${report.ndcgAt10} | warmP50=${report.latencyMs.warmP50}ms warmP95=${report.latencyMs.warmP95}ms ===`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
