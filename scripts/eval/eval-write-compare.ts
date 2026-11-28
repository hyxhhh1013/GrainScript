/**
 * 对比两次 `eval:write-live` 快照：硬红线变化 + 6 维 Rubric 变化 + 成对盲评（Pairwise A/B）。
 *
 * 用法：
 *   npm run eval:write-compare -- .tmp/eval-write-live/baseline .tmp/eval-write-live/<candidate>
 *   npm run eval:write-compare -- <baseline> <candidate> --no-pairwise
 *   npm run eval:write-compare -- <baseline> <candidate> --swap   # 交换 A/B 顺序盲评
 *
 * 退出码：若出现硬红线退化（原 PASS 现 FAIL）或成对盲评明显落败，退出码为 1。
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import { evaluateQualityPairwise } from "../../src/lib/quality-eval/llm-judge";
import type { LiveWriteRunSnapshot } from "./eval-write-live";

function loadSnapshot(dirOrFile: string): LiveWriteRunSnapshot {
  const resolved = path.resolve(dirOrFile);
  const manifestPath = fs.statSync(resolved).isDirectory()
    ? path.join(resolved, "manifest.json")
    : resolved;
  return JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as LiveWriteRunSnapshot;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const noPairwise = argv.includes("--no-pairwise");
  const swap = argv.includes("--swap");
  const paths = argv.filter((a) => !a.startsWith("--"));
  if (paths.length < 2) {
    console.error("用法：npm run eval:write-compare -- <baselineDir> <candidateDir> [--no-pairwise] [--swap]");
    process.exit(1);
  }

  const baseline = loadSnapshot(paths[0]);
  const candidate = loadSnapshot(paths[1]);
  const baseById = new Map(baseline.cases.map((c) => [c.caseId, c]));

  console.log(`\n========== 写作质量对照：${baseline.tag} (baseline) vs ${candidate.tag} (candidate) ==========\n`);

  let regressions = 0;
  let wins = 0;
  let ties = 0;
  let losses = 0;

  for (const cand of candidate.cases) {
    const base = baseById.get(cand.caseId);
    if (!base) {
      console.log(`[SKIP] ${cand.caseId} 不在 baseline 中`);
      continue;
    }

    const baseGate = base.hardGatesPassed ? "PASS" : `FAIL(${base.hardGateFindings.length})`;
    const candGate = cand.hardGatesPassed ? "PASS" : `FAIL(${cand.hardGateFindings.length})`;
    const gateRegressed = base.hardGatesPassed && !cand.hardGatesPassed;
    if (gateRegressed) regressions += 1;

    const baseRubric = base.rubric.skipped ? "-" : base.rubric.meanScore.toFixed(2);
    const candRubric = cand.rubric.skipped ? "-" : cand.rubric.meanScore.toFixed(2);
    const rubricDelta =
      !base.rubric.skipped && !cand.rubric.skipped
        ? `${cand.rubric.meanScore - base.rubric.meanScore >= 0 ? "+" : ""}${(cand.rubric.meanScore - base.rubric.meanScore).toFixed(2)}`
        : "-";

    console.log(`### ${cand.caseId} (${cand.label})`);
    console.log(
      `  硬红线: ${baseGate} → ${candGate}${gateRegressed ? "  [REGRESSION]" : ""} | WQC: ${base.wqcVerdict} → ${cand.wqcVerdict} | Rubric: ${baseRubric} → ${candRubric} (${rubricDelta}) | 字数: ${base.charCount} → ${cand.charCount}`,
    );

    if (!noPairwise) {
      const pw = await evaluateQualityPairwise({
        title: cand.title,
        sectionLabel: cand.label,
        constraintsNote: cand.constraintsNote,
        baselineDraft: base.draft,
        candidateDraft: cand.draft,
        swapOrder: swap,
      });
      if (pw.skipped) {
        console.log(`  成对盲评: 跳过（${pw.skipReason}）`);
      } else {
        if (pw.overallWinner === "candidate") wins += 1;
        else if (pw.overallWinner === "baseline") losses += 1;
        else ties += 1;
        console.log(`  成对盲评胜者: ${pw.overallWinner.toUpperCase()} — ${pw.summary}`);
        for (const d of pw.dimensions) {
          console.log(`    · [${d.label}] ${d.winner}: ${d.reason}`);
        }
      }
    }
    console.log("");
  }

  console.log(`========== 汇总 ==========`);
  console.log(`硬红线退化数: ${regressions}`);
  if (!noPairwise) {
    console.log(`成对盲评 (candidate): ${wins} 胜 / ${ties} 平 / ${losses} 负`);
  }

  if (regressions > 0 || (losses > wins && losses > 0)) {
    console.error("结论：检测到回归或整体质量下降（退出码 1）。");
    process.exit(1);
  }
  console.log("结论：未检测到质量回归（PASS）。");
}

main().catch((err: unknown) => {
  console.error("eval:write-compare 失败：", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
