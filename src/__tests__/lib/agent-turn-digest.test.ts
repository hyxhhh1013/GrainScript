import { describe, expect, it } from "vitest";
import {
  appendTurnDigest,
  buildTurnDigest,
  collectTaskCards,
} from "@/lib/agent/core/turn-digest";

describe("turn digest task cards", () => {
  it("counts stacked goals and nudges in one LLM payload", () => {
    const cards = collectTaskCards([
      { role: "system", content: "你是助手\n\n可用工具：\n- inspect_project" },
      { role: "user", content: "【项目简报】标题：测试" },
      {
        role: "user",
        content: "看看项目现在卡在哪\n\n【系统】本轮是诊断任务：必须先调用 inspect_project",
      },
      { role: "user", content: "【本轮任务】只做这一件事，做完停下。\n先问用户下一步。" },
      { role: "user", content: "【系统】计划尚有未完成子任务。只推进当前这一步。" },
      { role: "user", content: "Tool result (inspect_project):\n[inspect_project] 缺大纲" },
    ]);
    expect(cards.map((c) => c.kind)).toEqual([
      "intent_hint",
      "turn_task",
      "plan_continue",
    ]);
  });

  it("classifies the replacement state card", () => {
    const cards = collectTaskCards([
      { role: "user", content: "看看项目现在卡在哪" },
      {
        role: "user",
        content:
          "【当前状态（系统，每轮更新；与历史中的旧提示冲突时以此为准）】\n阶段：诊断",
      },
    ]);
    expect(cards.map((c) => c.kind)).toEqual(["user_goal", "phase_card"]);
    expect(cards.length).toBeGreaterThanOrEqual(2);
  });

  it("builds digest hashes without mixing briefing into systemHash", () => {
    const digest = buildTurnDigest({
      goal: "看看项目现在卡在哪",
      intentKind: "diagnose",
      decision: { action: "ask_user", source: "llm", ms: 12 },
      messages: [
        { role: "system", content: "sys-a\n可用工具：\n- inspect_project" },
        { role: "user", content: "【项目简报】秘密题目" },
        { role: "user", content: "【本轮任务】只做这一件事" },
      ],
      toolTrace: [{ at: 1, tool: "inspect_project", ok: true }],
    });
    expect(digest.taskCardCount).toBe(1);
    expect(digest.systemHash).not.toBe(digest.briefingHash);
    expect(digest.toolSeq).toEqual(["inspect_project"]);
    const next = appendTurnDigest([digest], digest);
    expect(next).toHaveLength(2);
  });
});
