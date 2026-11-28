import type {
  DecisionGrade,
  DecisionLabel,
  DecisionRun,
  DecisionTask,
} from "@/lib/eval/decision-bench/types";

function asText(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function isGradable(label: DecisionLabel): boolean {
  return (label.status === "labeled" || label.status === "holdout") && label.expectAct.length > 0;
}

export function gradeDecision(label: DecisionLabel, run: DecisionRun): DecisionGrade {
  const failures: string[] = [];
  if (run.act === "error" || run.act === "limit") {
    failures.push(run.act === "limit" ? "步数用完仍没做决定" : `运行出错：${run.error ?? "未知"}`);
    return { pass: false, failures };
  }
  if (!label.expectAct.includes(run.act)) {
    failures.push(`第一步应为 ${label.expectAct.join(" / ")}，实际 ${run.act}`);
  }
  for (const tool of label.mustNot ?? []) {
    if (run.attempts.some((a) => a.tool === tool)) failures.push(`尝试了不该调的 ${tool}`);
  }
  const decidedAt = run.call
    ? run.attempts.findIndex((a) => a.tool === run.call?.tool && !a.blocked)
    : run.attempts.length;
  const before = run.attempts.slice(0, decidedAt < 0 ? run.attempts.length : decidedAt);
  for (const tool of label.readFirst ?? []) {
    if (!before.some((a) => a.tool === tool && !a.blocked)) failures.push(`做决定前没先调 ${tool}`);
  }
  const params = run.call?.params ?? {};
  for (const [key, want] of Object.entries(label.paramEquals ?? {})) {
    const got = asText(params[key]);
    if (got !== String(want)) failures.push(`参数 ${key} 应为「${want}」，实际「${got.slice(0, 80)}」`);
  }
  for (const [key, want] of Object.entries(label.paramIncludes ?? {})) {
    const got = asText(params[key]);
    if (!got.includes(want)) failures.push(`参数 ${key} 应包含「${want}」，实际「${got.slice(0, 80)}」`);
  }
  return { pass: failures.length === 0, failures };
}

export interface DecisionTaskReport {
  id: string;
  status: DecisionLabel["status"];
  runs: Array<{ act: string; pass: boolean; failures: string[]; ms: number }>;
  /** k 次全过才算过（pass^k） */
  pass: boolean;
  /** 至少过一次 */
  passAny: boolean;
  observedAct: string;
}

export function reportTask(task: DecisionTask, runs: readonly DecisionRun[]): DecisionTaskReport {
  const graded = runs.map((run) => ({ run, grade: gradeDecision(task.label, run) }));
  return {
    id: task.id,
    status: task.label.status,
    runs: graded.map(({ run, grade }) => ({
      act: run.act,
      pass: grade.pass,
      failures: grade.failures,
      ms: run.ms,
    })),
    pass: graded.length > 0 && graded.every((g) => g.grade.pass),
    passAny: graded.some((g) => g.grade.pass),
    observedAct: task.observed.act,
  };
}
