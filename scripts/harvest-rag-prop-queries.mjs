/**
 * 从 AgentSession 快照 JSON 文件抽出待标注主张清单（只读，不写回原文件）。
 *
 *   node scripts/harvest-rag-prop-queries.mjs <snapshot.json>
 */

import fs from "fs";
import path from "path";
import { harvestRagPropQueries } from "./lib/rag-prop-harvest.mjs";

const target = process.argv[2];
if (!target) {
  console.error("用法: node scripts/harvest-rag-prop-queries.mjs <snapshot.json>");
  process.exit(1);
}

const resolved = path.resolve(process.cwd(), target);
const raw = JSON.parse(fs.readFileSync(resolved, "utf8"));
const rows = harvestRagPropQueries(raw);
process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
