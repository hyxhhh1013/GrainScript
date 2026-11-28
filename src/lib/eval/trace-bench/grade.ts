import type { AgentPhaseState } from "@/contracts/agent-phase";
import type { EvidenceClaim } from "@/contracts/data-source";
import { buildPhaseStateCard } from "@/lib/agent/core/phase-card";
import { phaseShadowReason } from "@/lib/agent/core/phase-flags";
import { reconcileResultsNumbers } from "@/lib/agent/writing/results-number-reconcile";
import type { AgentProjectSnapshot } from "@/lib/agent/project-loader";
import {
  evaluatePhaseGate,
  evaluatePostGates,
  evaluatePreGates,
} from "@/lib/agent/langgraph/tool-gates";
import type { AgentGraphStateType } from "@/lib/agent/langgraph/state";
import type { AgentContext, ToolDefinition } from "@/lib/agent/types";
import type { GateTraceTask, TraceTask } from "@/lib/eval/trace-bench/types";

function toolOf(name: string): ToolDefinition {
  const safety = name === "write_section" || name === "refine_content" ? "write" : "read";
  return {
    name,
    description: name,
    parameters: { type: "object", properties: {}, required: [] },
    safety,
    execute: async () => ({ success: true as const }),
  };
}

function projectOf(task: GateTraceTask): AgentProjectSnapshot {
  const project = task.project ?? {};
  const claims: EvidenceClaim[] = Array.from(
    { length: project.claimCount ?? 0 },
    (_, index) => ({
      id: `C${index + 1}`,
      sourceId: "D1",
      sourceType: "data",
      type: "comparison",
      text: "已确认",
      values: { v: index + 1 },
      variables: ["v"],
      tolerance: 5,
    }),
  );
  return {
    title: "评测项目",
    mode: project.mode ?? "review",
    language: "zh",
    template: "sci",
    citationStyle: "gbt7714",
    researchDirection: "",
    outline: project.outlineReady ? "大纲".repeat(20) : "",
    references: [],
    dataClaims: claims,
    currentPhase: project.outlineReady ? 3 : 1,
    hasWritingBlueprint: Boolean(project.hasWritingBlueprint),
    hasArgumentBlueprint: false,
    sectionFills: [],
    hasPaperConfig: project.hasPaperConfig ?? true,
    agentEntryMode: project.entryMode ?? null,
  };
}

function gradeGate(task: GateTraceTask): string[] {
  const failures: string[] = [];
  const snapshot = projectOf(task);
  const state = {
    goal: task.goal,
    intentKind: task.intentKind ?? null,
    approvedCheckpointKinds: [],
    messages: (task.userMessages ?? []).map((content) => ({ role: "user" as const, content })),
    observations: [],
  } as unknown as AgentGraphStateType;
  const agentContext = {
    userId: "trace",
    projectId: task.source.sessionId,
    signal: new AbortController().signal,
    budget: { maxIterations: 32, currentIteration: 0, maxToolCalls: 64, toolCallCount: 0 },
    projectSnapshot: snapshot,
    phaseMode: task.phaseMode ?? "off",
    phaseState: task.phase
      ? {
          phase: task.phase,
          packPhase: 1,
          nextAction: null,
          doneWhen: "",
        } satisfies AgentPhaseState
      : null,
  } as AgentContext;

  const blocks: string[] = [];
  for (const step of task.steps) {
    const input = {
      tool: toolOf(step.tool),
      params: step.params,
      state,
      agentContext,
      recentObservations: [],
    };
    if (task.expect.shadowMustBeNull) {
      const shadow = phaseShadowReason(step.tool, agentContext);
      if (shadow) failures.push(`${step.tool} 仍记影子轨迹：${shadow}`);
    }
    const pre = evaluatePreGates(input);
    if (!pre.ok) blocks.push(pre.error);
    const phase = evaluatePhaseGate(input);
    if (!phase.ok) blocks.push(phase.error);
  }

  const stagnant = task.stagnantReads ?? 0;
  for (let i = 0; i < stagnant; i += 1) {
    const post = evaluatePostGates({
      tool: toolOf("read_attachment"),
      result: { success: true, summary: "已读" },
      state,
      agentContext,
    });
    if (!post.ok && post.kind === "break") blocks.push(post.warning);
  }

  if (task.expect.decision === "allow" && blocks.length > 0) {
    failures.push(`应放行，实际拦住：${blocks.join(" | ")}`);
  }
  if (task.expect.decision === "block") {
    if (blocks.length === 0) failures.push("应拦住，实际放行");
    const needle = task.expect.reasonIncludes;
    if (needle && !blocks.some((item) => item.includes(needle))) {
      failures.push(`拦住的原因里没有「${needle}」：${blocks.join(" | ") || "（无）"}`);
    }
  }
  return failures;
}

export function gradeTraceTask(task: TraceTask): string[] {
  if (task.kind === "card") {
    const card = buildPhaseStateCard({
      phaseState: {
        phase: task.phase,
        packPhase: 1,
        nextAction: task.nextAction,
        doneWhen: task.doneWhen,
      },
      turnTask: task.turnTask,
    });
    const text = card?.content ?? "";
    return task.expect.mustNotContain
      .filter((piece) => text.includes(piece))
      .map((piece) => `阶段卡仍含「${piece}」`);
  }
  if (task.kind === "result_numbers") {
    const result = reconcileResultsNumbers(task.draft, task.claims);
    if (task.expect.decision === "allow") {
      return result.ok ? [] : [`应放行，实际：${result.message}`];
    }
    if (result.ok) return ["应拦住未声明的精确数字，实际放行"];
    const needle = task.expect.reasonIncludes;
    if (needle && !result.message.includes(needle)) {
      return [`原因里没有「${needle}」：${result.message}`];
    }
    return [];
  }
  return gradeGate(task);
}
