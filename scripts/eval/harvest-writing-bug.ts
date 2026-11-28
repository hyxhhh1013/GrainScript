/**
 * 线上/实测坏 Case 一键沉淀脚本：
 * 从 `eval:write-live` 快照中抽取指定 case，生成可直接粘入 `write-qa-fixtures.ts` 的脱敏回归样例模板。
 *
 * 用法：
 *   npx tsx scripts/eval/harvest-writing-bug.ts <manifest.json> <caseId> [--expect pass|repair|block]
 */
import fs from "fs";
import path from "path";
import type { LiveWriteRunSnapshot } from "./eval-write-live";

function main(): void {
  const args = process.argv.slice(2);
  const expectIdx = args.indexOf("--expect");
  const expectVerdict =
    expectIdx >= 0 && args[expectIdx + 1] ? args[expectIdx + 1] : "repair";
  const positional = args.filter(
    (a, i) => !a.startsWith("--") && (expectIdx < 0 || i !== expectIdx + 1),
  );

  if (positional.length < 2) {
    console.error(
      "用法：npx tsx scripts/eval/harvest-writing-bug.ts <manifest.json> <caseId> [--expect pass|repair|block]",
    );
    process.exit(1);
  }

  const manifestPath = path.resolve(positional[0]);
  const caseId = positional[1];
  const snap = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as LiveWriteRunSnapshot;
  const found = snap.cases.find((c) => c.caseId === caseId);
  if (!found) {
    console.error(
      `未找到 caseId=${caseId}，可选：${snap.cases.map((c) => c.caseId).join(", ")}`,
    );
    process.exit(1);
  }

  const snippet = {
    id: `${found.sectionKey}/harvest-${found.caseId}`,
    sectionKey: found.sectionKey,
    expect: expectVerdict,
    expectCodes: found.wqcFindings.map((f) => f.code),
    hardGateCodes: found.hardGateFindings.map((f) => f.code),
    text: found.draft.slice(0, 600),
  };

  console.log("// 复制到 src/lib/quality-eval/write-qa-fixtures.ts（请按需补齐 expectCodes / forbidCodes）");
  console.log(JSON.stringify(snippet, null, 2));
}

main();
