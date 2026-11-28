/**
 * 线上 Agent 会话 → 本机私有评测候选池。只读。
 *
 *   node scripts/eval/harvest-sessions.mjs [--days 30] [--limit 200] [--id <sessionId>]
 *
 * 令牌与运维 MCP 共用：%USERPROFILE%\.grainscript\ops.env（OPS_MCP_TOKEN、OPS_BASE_URL）。
 * 输出在仓库外：%USERPROFILE%\.grainscript\eval-private\
 *   sessions/<id>.json   按轮切开的整份会话（用户/项目 id 已在服务器端哈希）
 *   candidates.jsonl     带信号的轮次，一行一条，供人工标注「应该怎样」
 * 内含未发表实验数据，禁止拷进仓库。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_BASE = "http://localhost:3000";
const OUT_DIR = path.join(os.homedir(), ".grainscript", "eval-private");

function loadLocalEnv() {
  const file = path.join(os.homedir(), ".grainscript", "ops.env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

function parseArgs(argv) {
  const args = { days: 30, limit: 200, id: "" };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === "--days") { args.days = Number(value); i += 1; }
    else if (key === "--limit") { args.limit = Number(value); i += 1; }
    else if (key === "--id") { args.id = String(value || ""); i += 1; }
  }
  return args;
}

async function ops(pathname, init = {}) {
  const base = (process.env.OPS_BASE_URL || DEFAULT_BASE).replace(/\/$/, "");
  const token = process.env.OPS_MCP_TOKEN?.trim() || "";
  if (token.length < 24) throw new Error("未配置 OPS_MCP_TOKEN（~/.grainscript/ops.env）");
  const res = await fetch(`${base}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    signal: AbortSignal.timeout(60_000),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.success) {
    throw new Error(`${pathname}: ${payload?.error || res.statusText}`);
  }
  return payload.data;
}

async function listSessionIds(days, limit) {
  const safeDays = Number.isInteger(days) && days > 0 ? Math.min(days, 365) : 30;
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 200) : 200;
  const data = await ops("/api/ops/sql", {
    method: "POST",
    body: JSON.stringify({
      sql: `SELECT id FROM "AgentSession" WHERE "updatedAt" >= now() - interval '${safeDays} days' ORDER BY "updatedAt" DESC LIMIT ${safeLimit}`,
    }),
  });
  return (data.rows || []).map((row) => row.id).filter(Boolean);
}

async function listFeedbackSessionIds(days) {
  const safeDays = Number.isInteger(days) && days > 0 ? Math.min(days, 90) : 30;
  const rows = await ops(`/api/ops/feedback?rating=all&days=${safeDays}&limit=200`);
  return (rows || []).map((row) => row.sessionId).filter(Boolean);
}

/** 候选排序：用户踩的最先，其次是用户纠正、短回复没推进、本轮被停 */
const SIGNAL_WEIGHT = {
  user_down: 100,
  user_correction_next: 10,
  continue_no_progress: 8,
  turn_stopped: 6,
  tool_error: 3,
  user_up: -5,
};

function priorityOf(signals) {
  return signals.reduce((sum, code) => sum + (SIGNAL_WEIGHT[code] ?? 1), 0);
}

function seqOf(turn) {
  return turn.actions.map((a) => a.tool).join(" → ").slice(0, 300);
}

async function main() {
  loadLocalEnv();
  const args = parseArgs(process.argv.slice(2));
  const ids = args.id
    ? [args.id]
    : [...new Set([
      ...(await listFeedbackSessionIds(args.days).catch(() => [])),
      ...(await listSessionIds(args.days, args.limit)),
    ])];
  fs.mkdirSync(path.join(OUT_DIR, "sessions"), { recursive: true });

  const candidates = [];
  const signalCount = new Map();
  let turnTotal = 0;
  let withState = 0;
  for (const id of ids) {
    let session;
    try {
      session = await ops(`/api/ops/sessions/${encodeURIComponent(id)}/harvest`);
    } catch (err) {
      console.error(`跳过 ${id}: ${err instanceof Error ? err.message : err}`);
      continue;
    }
    fs.writeFileSync(
      path.join(OUT_DIR, "sessions", `${id}.json`),
      JSON.stringify(session, null, 2),
      "utf8",
    );
    if (session.hasTurnStates) withState += 1;
    for (const turn of session.turns) {
      turnTotal += 1;
      if (turn.signals.length === 0) continue;
      for (const code of turn.signals) signalCount.set(code, (signalCount.get(code) ?? 0) + 1);
      candidates.push({
        priority: priorityOf(turn.signals),
        sessionId: session.sessionId,
        turn: turn.turn,
        userTurn: turn.userTurn,
        kind: turn.kind,
        intentKind: turn.intentKind,
        user: turn.user.slice(0, 200),
        signals: turn.signals,
        ...(turn.feedback ? { feedback: turn.feedback } : {}),
        seq: seqOf(turn),
        hasState: Boolean(turn.start),
      });
    }
  }
  candidates.sort((a, b) => b.priority - a.priority);

  const file = args.id ? `candidates-${args.id}.jsonl` : "candidates.jsonl";
  fs.writeFileSync(
    path.join(OUT_DIR, file),
    candidates.map((row) => JSON.stringify(row)).join("\n") + (candidates.length ? "\n" : ""),
    "utf8",
  );

  console.log(`会话 ${ids.length}，带轮次状态 ${withState}；用户轮 ${turnTotal}，候选 ${candidates.length}`);
  for (const [code, n] of [...signalCount.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${code.padEnd(24)} ${n}`);
  }
  console.log(`输出：${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
