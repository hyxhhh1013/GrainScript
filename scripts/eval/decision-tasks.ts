/**
 * 私有候选池 → 下一步决策任务（待标注）。
 *
 *   npx --yes tsx scripts/eval/decision-tasks.ts
 *
 * 读 %USERPROFILE%\.grainscript\eval-private\sessions\*.json（先跑 eval:harvest），
 * 写同目录 decision-tasks.jsonl。已有任务的 label 原样保留，只追加新题；可疑轮次排前面。
 * 标注：把 label.status 改成 labeled（回归集）或 holdout（保留集），填 expectAct 等字段。
 * 内含未发表实验数据，禁止拷进仓库。
 */
import fs from "fs";
import os from "os";
import path from "path";
import type { HarvestSession } from "../../src/lib/eval/harvest/turns";
import { buildDecisionTasks } from "../../src/lib/eval/decision-bench/build";
import type { DecisionTask } from "../../src/lib/eval/decision-bench/types";

const ROOT = path.join(os.homedir(), ".grainscript", "eval-private");
const SESSIONS_DIR = path.join(ROOT, "sessions");
const TASKS_FILE = path.join(ROOT, "decision-tasks.jsonl");

const SIGNAL_WEIGHT: Record<string, number> = {
  user_down: 100,
  user_correction_next: 10,
  continue_no_progress: 8,
  turn_stopped: 6,
  tool_error: 3,
  user_up: -5,
};

function priority(task: DecisionTask): number {
  const signals = task.source.signals.reduce((sum, s) => sum + (SIGNAL_WEIGHT[s] ?? 0), 0);
  return signals + (task.project.fidelity === "recorded" ? 2 : 0);
}

function readTasks(): DecisionTask[] {
  if (!fs.existsSync(TASKS_FILE)) return [];
  return fs.readFileSync(TASKS_FILE, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as DecisionTask);
}

function main(): void {
  if (!fs.existsSync(SESSIONS_DIR)) {
    console.error(`没有私有数据：${SESSIONS_DIR}。先跑 npm run eval:harvest`);
    process.exit(1);
  }
  const existing = readTasks();
  const known = new Set(existing.map((t) => t.id));
  const fresh: DecisionTask[] = [];
  for (const file of fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith(".json"))) {
    const session = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, file), "utf8")) as HarvestSession;
    for (const task of buildDecisionTasks(session)) {
      if (!known.has(task.id)) fresh.push(task);
    }
  }
  fresh.sort((a, b) => priority(b) - priority(a));
  const all = [...existing, ...fresh];
  fs.writeFileSync(TASKS_FILE, all.map((t) => JSON.stringify(t)).join("\n") + (all.length ? "\n" : ""), "utf8");

  const by = (pick: (t: DecisionTask) => string) =>
    [...all.reduce((m, t) => m.set(pick(t), (m.get(pick(t)) ?? 0) + 1), new Map<string, number>())]
      .map(([k, n]) => `${k} ${n}`)
      .join("，");
  console.log(`决策任务 ${all.length}（新增 ${fresh.length}）`);
  console.log(`  标注状态：${by((t) => t.label.status)}`);
  console.log(`  触发方式：${by((t) => t.trigger)}`);
  console.log(`  项目状态：${by((t) => t.project.fidelity)}`);
  console.log(`  需人工填 expectAct（线上做法可疑）：${all.filter((t) => t.label.status === "draft" && t.label.expectAct.length === 0).length}`);
  console.log(`输出：${TASKS_FILE}`);
}

main();
