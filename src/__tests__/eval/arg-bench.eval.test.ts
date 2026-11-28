import { describe, expect, it } from "vitest";
import { ARG_TASKS } from "@/lib/eval/arg-bench/instances";
import { gradeArgTask } from "@/lib/eval/arg-bench/check";
import { parseWriteBullets } from "@/lib/agent/writing/spec-write-context";

describe("arg-bench: 线上工具参数形状", () => {
  it("task ids are unique", () => {
    const ids = ARG_TASKS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const task of ARG_TASKS) {
    it(`${task.id} (${task.expect})`, () => {
      const graded = gradeArgTask(task);
      expect(graded.pass, graded.detail).toBe(true);
    });
  }

  it("bullets parser keeps order and strips list markers", () => {
    expect(parseWriteBullets("1. 背景\n2、缺口\n• 目标")).toEqual({
      ok: true,
      bullets: ["背景", "缺口", "目标"],
    });
    expect(parseWriteBullets(undefined)).toEqual({ ok: true, bullets: undefined });
    expect(parseWriteBullets({ a: 1 }).ok).toBe(false);
  });
});
