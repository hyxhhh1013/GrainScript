/**
 * 用当前代码回放私有候选池里的真实工具参数（SWE-bench 式）：
 *   FAIL_TO_PASS  线上因参数形状失败、现在应能收下的调用
 *   PASS_TO_PASS  线上收下了、现在仍须收下的调用
 *   STILL_FAIL    仍被拒；报错是否说了怎么改
 *
 *   npx --yes tsx scripts/eval/replay-private.ts
 *
 * 读 %USERPROFILE%\.grainscript\eval-private\sessions\*.json（先跑 harvest-sessions.mjs）。
 * 只打印计数与样例 id，不把参数写回仓库。
 */
import fs from "fs";
import os from "os";
import path from "path";
import type { HarvestSession } from "../../src/lib/eval/harvest/turns";
import { checkToolParams, hasArgChecker, isActionableArgError } from "../../src/lib/eval/arg-bench/check";

const SESSIONS_DIR = path.join(os.homedir(), ".grainscript", "eval-private", "sessions");
const SHAPE_ERROR = /bullets|sectionSpec|JSON|不是对象|数组/;

function loadSessions(): HarvestSession[] {
  if (!fs.existsSync(SESSIONS_DIR)) {
    console.error(`没有私有数据：${SESSIONS_DIR}。先跑 node scripts/eval/harvest-sessions.mjs`);
    process.exit(1);
  }
  return fs.readdirSync(SESSIONS_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, f), "utf8")) as HarvestSession);
}

function main(): void {
  const counts = { failToPass: 0, passToPass: 0, passBroken: 0, stillFailActionable: 0, stillFailVague: 0 };
  const samples: Record<string, string[]> = { passBroken: [], stillFailVague: [], failToPass: [] };
  for (const session of loadSessions()) {
    for (const turn of session.turns) {
      turn.actions.forEach((action, i) => {
        if (!hasArgChecker(action.tool)) return;
        const obs = turn.observations.filter((o) => o.tool === action.tool)[
          turn.actions.slice(0, i).filter((a) => a.tool === action.tool).length
        ];
        if (!obs) return;
        const now = checkToolParams(action.tool, action.params);
        const ref = `${session.sessionId}#${turn.turn}:${action.tool}`;
        const shapeFail = !obs.ok && SHAPE_ERROR.test(obs.error ?? "");
        if (obs.ok) {
          if (now.ok) counts.passToPass += 1;
          else { counts.passBroken += 1; samples.passBroken.push(ref); }
        } else if (shapeFail) {
          if (now.ok) { counts.failToPass += 1; samples.failToPass.push(ref); }
          else if (isActionableArgError(now.error)) counts.stillFailActionable += 1;
          else { counts.stillFailVague += 1; samples.stillFailVague.push(ref); }
        }
      });
    }
  }
  console.log("工具参数回放（当前代码 vs 线上录制）");
  console.log(`  FAIL_TO_PASS（线上失败，现在收下）  ${counts.failToPass}`);
  console.log(`  PASS_TO_PASS（线上收下，现在仍收下）${counts.passToPass}`);
  console.log(`  回退（线上收下，现在被拒）          ${counts.passBroken}`);
  console.log(`  仍被拒，报错可据此改对              ${counts.stillFailActionable}`);
  console.log(`  仍被拒，报错没说怎么改              ${counts.stillFailVague}`);
  for (const [k, list] of Object.entries(samples)) {
    if (list.length) console.log(`  ${k}: ${list.slice(0, 5).join(", ")}`);
  }
  if (counts.passBroken > 0) process.exitCode = 1;
}

main();
