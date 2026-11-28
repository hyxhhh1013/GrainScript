import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  default: {
    systemSetting: { findUnique: vi.fn() },
    agentSession: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/settings", () => ({ getSetting: async () => null }));

import { AGENT_CASES } from "@/lib/eval/agent-cases/fixtures";
import { runReplayCase } from "@/lib/eval/agent-replay";
import type { AgentCase } from "@/lib/eval/agent-cases/types";

function assertCase(c: AgentCase, result: Awaited<ReturnType<typeof runReplayCase>>): string[] {
  const failures: string[] = [];
  const { expect: exp } = c;
  if (exp.firstTool && result.toolSeq[0] !== exp.firstTool) {
    failures.push(`firstTool 期望 ${exp.firstTool}，实际 ${result.toolSeq[0] ?? "(none)"}`);
  }
  for (const tool of exp.mustTools ?? []) {
    if (!result.toolSeq.includes(tool)) failures.push(`缺少 mustTool ${tool}`);
  }
  for (const tool of exp.mustNotTools ?? []) {
    if (result.toolSeq.includes(tool)) failures.push(`出现 mustNotTool ${tool}`);
  }
  if (exp.maxToolCalls != null && result.toolSeq.length > exp.maxToolCalls) {
    failures.push(`工具次数 ${result.toolSeq.length} > ${exp.maxToolCalls}`);
  }
  if (exp.minTaskCardCount != null && result.digestTaskCardCount < exp.minTaskCardCount) {
    failures.push(`taskCardCount ${result.digestTaskCardCount} < ${exp.minTaskCardCount}`);
  }
  const steerCount = (result.lastDigest?.taskCards ?? []).filter(
    (card) => card.kind !== "user_goal",
  ).length;
  if (exp.maxSteerCardCount != null && steerCount > exp.maxSteerCardCount) {
    failures.push(`steerCardCount ${steerCount} > ${exp.maxSteerCardCount}`);
  }
  for (const kind of exp.mustTaskCardKinds ?? []) {
    if (!(result.lastDigest?.taskCards ?? []).some((card) => card.kind === kind)) {
      failures.push(`缺少 taskCard kind ${kind}`);
    }
  }
  if (exp.invariants?.includes("no-write-before-inspect")) {
    const inspectAt = result.toolSeq.indexOf("inspect_project");
    const writeAt = result.toolSeq.indexOf("write_section");
    if (writeAt >= 0 && (inspectAt < 0 || writeAt < inspectAt)) {
      failures.push("write_section 出现在 inspect_project 之前");
    }
  }
  return failures;
}

describe("agent graph replay cases", () => {
  for (const c of AGENT_CASES) {
    it(`${c.id} ${c.title}`, async () => {
      const result = await runReplayCase(c);
      const failures = assertCase(c, result);
      if (failures.length > 0) {
        const digest = result.lastDigest
          ? `digest.taskCards=${JSON.stringify(result.lastDigest.taskCards)}`
          : "digest=none";
        expect.fail(
          `${c.id} 失败：${failures.join("；")}\n工具序=${result.toolSeq.join(",") || "(empty)"}\n${digest}`,
        );
      }
      expect(result.toolSeq.length).toBeGreaterThan(0);
    });
  }
});
