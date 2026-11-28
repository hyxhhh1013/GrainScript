/**
 * 工具参数回放：线上录下的参数过一遍当前解析，不连库、不调模型。
 * 只覆盖「参数形状」这一层；业务门禁见 trace-bench。
 */
import { parseWriteBullets, parseWriteSectionSpec, describeSectionSpecRejection } from "@/lib/agent/writing/spec-write-context";

export type ArgCheckResult = { ok: true } | { ok: false; error: string };

type ArgChecker = (params: Record<string, unknown>) => ArgCheckResult;

const CHECKERS: Record<string, ArgChecker> = {
  write_section(params) {
    const bullets = parseWriteBullets(params.bullets);
    if (!bullets.ok) return { ok: false, error: bullets.error };
    const spec = params.sectionSpec;
    if (spec != null && String(spec).trim() && !parseWriteSectionSpec(spec)) {
      return { ok: false, error: describeSectionSpecRejection(spec) };
    }
    return { ok: true };
  },
};

export function hasArgChecker(tool: string): boolean {
  return tool in CHECKERS;
}

export function checkToolParams(tool: string, params: Record<string, unknown>): ArgCheckResult {
  const checker = CHECKERS[tool];
  return checker ? checker(params) : { ok: true };
}

/** 报错之后模型要能自己改对：必须点名缺什么或该怎么传 */
export function isActionableArgError(error: string): boolean {
  return /缺少|需要|必须|不要传|省略/.test(error);
}

export interface ArgTask {
  id: string;
  tool: string;
  /** 线上报错原文或摘要 */
  observedError: string;
  sessionId?: string;
  paramsSource: "recorded" | "reconstructed";
  params: Record<string, unknown>;
  /** accept：现在应能收下；reject：应拒绝且报错可据此改对 */
  expect: "accept" | "reject";
}

export function gradeArgTask(task: ArgTask): { pass: boolean; detail: string } {
  const result = checkToolParams(task.tool, task.params);
  if (task.expect === "accept") {
    return result.ok
      ? { pass: true, detail: "已收下" }
      : { pass: false, detail: `仍被拒：${result.error}` };
  }
  if (result.ok) return { pass: false, detail: "本应拒绝却收下了" };
  return isActionableArgError(result.error)
    ? { pass: true, detail: result.error }
    : { pass: false, detail: `拒绝但报错没说怎么改：${result.error}` };
}
