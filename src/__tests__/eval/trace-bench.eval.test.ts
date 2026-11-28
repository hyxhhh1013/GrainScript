import { describe, expect, it } from "vitest";
import { gradeTraceTask } from "@/lib/eval/trace-bench/grade";
import { TRACE_TASKS } from "@/lib/eval/trace-bench/instances";

describe("trace bench", () => {
  it("keeps a frozen source on every real-session task", () => {
    const ids = new Set<string>();
    for (const task of TRACE_TASKS) {
      expect(ids.has(task.id), task.id).toBe(false);
      ids.add(task.id);
      expect(task.source.sessionId.length).toBeGreaterThan(8);
      expect(task.goal.trim().length).toBeGreaterThan(0);
      expect(task.source.observed.trim().length).toBeGreaterThan(0);
    }
    expect(TRACE_TASKS.length).toBeGreaterThanOrEqual(8);
  });

  for (const task of TRACE_TASKS) {
    it(`${task.id} ${task.source.sessionId}`, () => {
      const failures = gradeTraceTask(task);
      expect(failures, failures.join("\n")).toEqual([]);
    });
  }
});
