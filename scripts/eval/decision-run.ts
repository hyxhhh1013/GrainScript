/**
 * 用当前编排 + 真模型跑已标注的下一步决策任务（会花模型费用，不进 CI）。
 *
 *   npx --yes tsx scripts/eval/decision-run.ts [--set regression|holdout|all] [--k 3] [--id <taskId>]
 *                                             [--concurrency 2] [--phase-card]
 *
 * 读 %USERPROFILE%\.grainscript\eval-private\decision-tasks.jsonl（label.status = labeled / holdout）。
 * 每题跑 k 次，k 次全过才算过（pass^k）。报告写 decision-reports/<时间>.json，
 * 与上一份同集合报告对比：上次过、这次不过的题算回退，退出码 1。
 * Key 与数据库读仓库根目录 .env（与本地 dev 相同）。
 */
import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { isGradable, reportTask, type DecisionTaskReport } from "../../src/lib/eval/decision-bench/grade";
import { runDecisionTask } from "../../src/lib/eval/decision-bench/run";
import type { DecisionRun, DecisionTask } from "../../src/lib/eval/decision-bench/types";

const ROOT = path.join(os.homedir(), ".grainscript", "eval-private");
const TASKS_FILE = path.join(ROOT, "decision-tasks.jsonl");
const REPORT_DIR = path.join(ROOT, "decision-reports");

type TaskSet = "regression" | "holdout" | "all";

interface Args {
  set: TaskSet;
  k: number;
  id: string;
  concurrency: number;
  phaseCard: boolean;
}

interface RunReport {
  at: string;
  set: TaskSet;
  k: number;
  phaseCard: boolean;
  tasks: DecisionTaskReport[];
}

function parseArgs(argv: string[]): Args {
  const args: Args = { set: "regression", k: 3, id: "", concurrency: 2, phaseCard: false };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i + 1];
    if (argv[i] === "--set" && (value === "regression" || value === "holdout" || value === "all")) {
      args.set = value;
      i += 1;
    } else if (argv[i] === "--k") {
      args.k = Math.max(1, Math.min(10, Number(value) || 3));
      i += 1;
    } else if (argv[i] === "--id") {
      args.id = value ?? "";
      i += 1;
    } else if (argv[i] === "--concurrency") {
      args.concurrency = Math.max(1, Math.min(6, Number(value) || 2));
      i += 1;
    } else if (argv[i] === "--phase-card") {
      args.phaseCard = true;
    }
  }
  return args;
}

function loadTasks(args: Args): DecisionTask[] {
  if (!fs.existsSync(TASKS_FILE)) {
    console.error(`没有任务：${TASKS_FILE}。先跑 npm run eval:harvest，再跑 npm run eval:decision:tasks`);
    process.exit(1);
  }
  return fs.readFileSync(TASKS_FILE, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as DecisionTask)
    .filter((t) => isGradable(t.label))
    .filter((t) => (args.id ? t.id === args.id : true))
    .filter((t) =>
      args.set === "all"
      || (args.set === "regression" && t.label.status === "labeled")
      || (args.set === "holdout" && t.label.status === "holdout"));
}

function previousReport(set: TaskSet): RunReport | null {
  if (!fs.existsSync(REPORT_DIR)) return null;
  const files = fs.readdirSync(REPORT_DIR).filter((f) => f.endsWith(".json")).sort().reverse();
  for (const file of files) {
    const report = JSON.parse(fs.readFileSync(path.join(REPORT_DIR, file), "utf8")) as RunReport;
    if (report.set === set) return report;
  }
  return null;
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await work(item);
    }
  }));
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const tasks = loadTasks(args);
  if (tasks.length === 0) {
    console.error("没有可评分的任务：把 label.status 改成 labeled / holdout 并填 expectAct");
    process.exit(1);
  }
  console.log(`跑 ${tasks.length} 题 × ${args.k} 次（${args.set}${args.phaseCard ? "，状态卡开" : ""}）`);

  const reports: DecisionTaskReport[] = [];
  await pool(tasks, args.concurrency, async (task) => {
    const runs: DecisionRun[] = [];
    for (let i = 0; i < args.k; i += 1) {
      runs.push(await runDecisionTask(task, { phaseCardEnabled: args.phaseCard }));
    }
    const report = reportTask(task, runs);
    reports.push(report);
    const mark = report.pass ? "过" : report.passAny ? "不稳" : "不过";
    console.log(`  [${mark}] ${task.id}  ${report.runs.map((r) => r.act).join(" / ")}`);
  });
  reports.sort((a, b) => a.id.localeCompare(b.id));

  const prev = previousReport(args.set);
  const out: RunReport = { at: new Date().toISOString(), set: args.set, k: args.k, phaseCard: args.phaseCard, tasks: reports };
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const file = path.join(REPORT_DIR, `${out.at.replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2), "utf8");

  const passed = reports.filter((r) => r.pass).length;
  const anyPassed = reports.filter((r) => r.passAny).length;
  console.log(`\npass^${args.k}：${passed}/${reports.length}；至少过一次：${anyPassed}/${reports.length}`);
  for (const r of reports.filter((x) => !x.pass)) {
    const why = [...new Set(r.runs.flatMap((run) => run.failures))].slice(0, 3).join("；");
    console.log(`  ${r.id}：${why}`);
  }
  if (prev) {
    const before = new Map(prev.tasks.map((t) => [t.id, t.pass]));
    const regressed = reports.filter((r) => before.get(r.id) === true && !r.pass).map((r) => r.id);
    const fixed = reports.filter((r) => before.get(r.id) === false && r.pass).map((r) => r.id);
    console.log(`对比 ${prev.at}：修好 ${fixed.length}，回退 ${regressed.length}`);
    if (regressed.length) console.log(`  回退：${regressed.join(", ")}`);
    if (regressed.length) process.exitCode = 1;
  }
  console.log(`报告：${file}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
