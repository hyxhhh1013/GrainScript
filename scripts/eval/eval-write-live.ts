/**
 * Agent 写作主链路微型实测套件（3–5 分钟跑完 4 个高频切片）。
 *
 * 用法：
 *   npm run eval:write-live                              # 跑全部 4 个切片
 *   npm run eval:write-live -- --case research-results-claims
 *   npm run eval:write-live -- --tag after-prompt --save-baseline
 *   npm run eval:write-live -- --no-rubric               # 跳过 LLM 6 维 Rubric 评分
 *
 * 输出目录：.tmp/eval-write-live/<timestamp>-<tag>/
 *   - manifest.json  完整元数据 + 硬红线 + WQC + 6 维 Rubric
 *   - drafts/<caseId>.md  各切片成稿正文与参考文献
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import type { WritingInput } from "../../src/lib/validations";
import { compileSectionSpec } from "../../src/lib/agent/writing/section-compiler";
import { buildSpecWriterDraft } from "../../src/lib/agent/writing/spec-write-context";
import { runAgentWriteSection } from "../../src/lib/agent/writing/writing-runner";
import { repairSectionDraft } from "../../src/lib/agent/writing/writing-patch-run";
import { checkHardGates } from "../../src/lib/quality-eval/checks";
import { evaluateQualityRubric } from "../../src/lib/quality-eval/llm-judge";
import {
  getLiveWritingCase,
  LIVE_WRITING_CASES,
  type LiveWritingCase,
} from "../../src/lib/quality-eval/live-cases";
import type {
  QualityEvalInput,
  QualityHardGateFinding,
  QualityRubricReport,
} from "../../src/lib/quality-eval/types";

const OUT_ROOT = path.join(process.cwd(), ".tmp", "eval-write-live");

interface CaseSnapshot {
  caseId: string;
  label: string;
  sectionKey: string;
  title: string;
  constraintsNote: string;
  elapsedMs: number;
  pipelineMode: "fast" | "full";
  charCount: number;
  references: string[];
  wqcVerdict: string;
  wqcFindings: Array<{ code: string; message: string }>;
  patchesCount: number;
  refined: boolean;
  hardGatesPassed: boolean;
  hardGateFindings: QualityHardGateFinding[];
  rubric: QualityRubricReport;
  draft: string;
}

export interface LiveWriteRunSnapshot {
  createdAt: string;
  tag: string;
  cases: CaseSnapshot[];
}

interface CliArgs {
  caseId: string;
  tag: string;
  saveBaseline: boolean;
  noRubric: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    caseId: "",
    tag: "run",
    saveBaseline: false,
    noRubric: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const cur = argv[i];
    if (cur === "--case" && argv[i + 1]) {
      args.caseId = argv[i + 1];
      i += 1;
    } else if (cur === "--tag" && argv[i + 1]) {
      args.tag = argv[i + 1].replace(/[^a-zA-Z0-9_-]/g, "_");
      i += 1;
    } else if (cur === "--save-baseline") {
      args.saveBaseline = true;
    } else if (cur === "--no-rubric") {
      args.noRubric = true;
    }
  }
  return args;
}

async function runSingleCase(
  item: LiveWritingCase,
  withRubric: boolean,
): Promise<CaseSnapshot> {
  console.log(`\n>>> [${item.id}] ${item.label} 开始...`);
  const started = Date.now();
  const ac = new AbortController();

  const compiled = compileSectionSpec({
    sectionKey: item.sectionKey,
    context: item.context,
    bullets: item.bullets,
    mode: item.projectMode,
    language: "zh",
    blueprint: null,
  });
  const specDraft = compiled
    ? buildSpecWriterDraft({
        spec: compiled.spec,
        context: item.context,
        source: compiled.source,
      })
    : item.context;

  const data: WritingInput = {
    title: item.title,
    section: item.sectionKey,
    context: specDraft,
    bullets: undefined,
    language: "zh",
    template: "sci",
    existingReferences: item.existingReferences ?? [],
    globalContext: item.globalContext,
    mode: "fast",
    retrievalMode: "balanced",
    researchDirection: item.researchDirection,
    projectMode: item.projectMode,
    citationStyle: "gbt7714",
    dataClaims: item.dataClaims ?? [],
    writerProfile: "slim",
  };

  const result = await runAgentWriteSection({
    data,
    context: specDraft,
    dataClaims: item.dataClaims ?? [],
    globalContext: item.globalContext,
    userId: "eval-write-live",
    signal: ac.signal,
    autoFix: true,
    onWritingEvent: (ev) => {
      if (ev.type === "pipeline_step") {
        console.log(`  [${item.id}] ${ev.step}/${ev.status} ${ev.detail ?? ""}`);
      }
    },
  });

  const repaired = await repairSectionDraft({
    draft: result.draft,
    sectionKey: item.sectionKey,
    maxRefIndex: result.references.length,
    userId: "eval-write-live",
    signal: ac.signal,
    projectMode: item.projectMode,
    allowRefine: result.allowPatchRefine,
    dataClaims: item.dataClaims ?? [],
    spec: compiled?.spec ?? null,
  });

  const evalInput: QualityEvalInput = {
    title: item.title,
    sections: [
      { key: item.sectionKey, title: item.label, content: repaired.draft },
    ],
    references: result.references.map((title, idx) => ({
      index: idx + 1,
      title,
    })),
    dataClaims: item.dataClaims,
    constraintsNote: item.constraintsNote,
  };

  const hardGateFindings = checkHardGates(evalInput);
  const rubric: QualityRubricReport = withRubric
    ? await evaluateQualityRubric(evalInput)
    : { dimensions: [], meanScore: 0, skipped: true, skipReason: "--no-rubric" };

  const elapsedMs = Date.now() - started;
  const gateText =
    hardGateFindings.length === 0 ? "PASS" : `FAIL(${hardGateFindings.length})`;
  const rubricText = rubric.skipped
    ? "skip"
    : `${rubric.meanScore.toFixed(2)}/5`;
  console.log(
    `<<< [${item.id}] ${(elapsedMs / 1000).toFixed(1)}s | mode=${result.pipelineMode} | ${repaired.draft.length}字 | WQC=${repaired.qaReport.verdict} | HardGate=${gateText} | Rubric=${rubricText}`,
  );
  for (const f of hardGateFindings) {
    console.log(`    ! [硬红线:${f.code}] ${f.message}`);
  }
  if (!rubric.skipped) {
    for (const d of rubric.dimensions) {
      console.log(`    [${d.label}] ${d.score}/5 — ${d.comment}`);
    }
  }

  return {
    caseId: item.id,
    label: item.label,
    sectionKey: item.sectionKey,
    title: item.title,
    constraintsNote: item.constraintsNote,
    elapsedMs,
    pipelineMode: result.pipelineMode,
    charCount: repaired.draft.length,
    references: result.references,
    wqcVerdict: repaired.qaReport.verdict,
    wqcFindings: repaired.qaReport.findings.map((f) => ({
      code: f.code,
      message: f.message,
    })),
    patchesCount: repaired.patches.length,
    refined: repaired.refined,
    hardGatesPassed: hardGateFindings.length === 0,
    hardGateFindings,
    rubric,
    draft: repaired.draft,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const selected: readonly LiveWritingCase[] = args.caseId
    ? (() => {
        const found = getLiveWritingCase(args.caseId);
        if (!found) {
          throw new Error(
            `未知 caseId: ${args.caseId}，可选：${LIVE_WRITING_CASES.map((c) => c.id).join(", ")}`,
          );
        }
        return [found];
      })()
    : LIVE_WRITING_CASES;

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const runDir = path.join(OUT_ROOT, `${stamp}-${args.tag}`);
  const draftsDir = path.join(runDir, "drafts");
  fs.mkdirSync(draftsDir, { recursive: true });

  const cases: CaseSnapshot[] = [];
  for (const item of selected) {
    const snap = await runSingleCase(item, !args.noRubric);
    cases.push(snap);
    const md = [
      `# ${snap.title} — ${snap.label}`,
      "",
      snap.draft,
      "",
      "## 参考文献",
      "",
      ...(snap.references.length > 0
        ? snap.references.map((r, i) => `[${i + 1}] ${r}`)
        : ["（无）"]),
    ].join("\n");
    fs.writeFileSync(path.join(draftsDir, `${snap.caseId}.md`), md, "utf-8");
  }

  const snapshot: LiveWriteRunSnapshot = {
    createdAt: new Date().toISOString(),
    tag: args.tag,
    cases,
  };
  fs.writeFileSync(
    path.join(runDir, "manifest.json"),
    JSON.stringify(snapshot, null, 2),
    "utf-8",
  );

  if (args.saveBaseline) {
    const baselineDir = path.join(OUT_ROOT, "baseline");
    fs.rmSync(baselineDir, { recursive: true, force: true });
    fs.cpSync(runDir, baselineDir, { recursive: true });
    console.log(`\n已同步保存为基线快照：${baselineDir}`);
  }

  const hardPass = cases.filter((c) => c.hardGatesPassed).length;
  console.log(`\n================ 汇总 ================`);
  console.log(`硬红线通过：${hardPass}/${cases.length}`);
  console.log(`快照路径：${runDir}`);
}

main().catch((err: unknown) => {
  console.error("eval:write-live 失败：", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
