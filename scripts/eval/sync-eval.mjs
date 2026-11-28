/**
 * 一键同步线上评测池（eval:sync）：
 * 1. harvest-sessions.mjs  拉取线上近期会话与赞踩反馈 → ~/.grainscript/eval-private/
 * 2. replay-private.ts     回放历史真实工具参数（SWE-bench 式 FAIL_TO_PASS / PASS_TO_PASS）
 * 3. decision-tasks.ts     增量更新下一步决策题库 decision-tasks.jsonl（保留已有标注）
 *
 * 用法：
 *   npm run eval:sync
 *   npm run eval:sync -- --days 14 --limit 100
 */
import { spawnSync } from "node:child_process";

const harvestArgs = process.argv.slice(2);
const npxBin = process.platform === "win32" ? "npx.cmd" : "npx";

const steps = [
  {
    title: "Step 1/3 · 拉取线上会话与单轮赞踩反馈 (harvest-sessions)",
    cmd: process.execPath,
    args: ["scripts/eval/harvest-sessions.mjs", ...harvestArgs],
    shell: false,
  },
  {
    title: "Step 2/3 · 回放真实工具参数回归 (replay-private)",
    cmd: npxBin,
    args: ["--yes", "tsx", "scripts/eval/replay-private.ts"],
    shell: process.platform === "win32",
  },
  {
    title: "Step 3/3 · 增量更新下一步决策题库 (decision-tasks)",
    cmd: npxBin,
    args: ["--yes", "tsx", "scripts/eval/decision-tasks.ts"],
    shell: process.platform === "win32",
  },
];

for (const step of steps) {
  console.log(`\n=== ${step.title} ===`);
  const res = spawnSync(step.cmd, step.args, {
    stdio: "inherit",
    shell: step.shell,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

console.log("\n✓ 线上评测池同步完成。如需跑真模型下一步决策评测，请执行：npm run eval:live");
