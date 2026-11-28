import { describe, expect, it } from "vitest";
import type { AgentUiMessage } from "@/contracts/agent-session";
import { computeTurnFeedbackSlots, turnKeyId } from "@/lib/agent/session/turn-feedback";
import { mergeSessionTranscripts, stampLatestUserTurn } from "@/lib/agent/ui-transcript";
import { countUserTurns } from "@/lib/agent/core/turn-state";

describe("agent turn feedback keys", () => {
  it("history merge numbers user lines per session, matching the server count", () => {
    const s1: AgentUiMessage[] = [
      { kind: "user", text: "写引言" },
      { kind: "summary", summary: { text: "好了", toolCallCount: 1, keyFindings: [] } },
      { kind: "user", text: "继续" },
      { kind: "thought", text: "写完正文" },
    ];
    const merged = mergeSessionTranscripts([
      { id: "s1", goal: "写引言", uiTranscript: s1 },
      { id: "s2", goal: "看看", uiTranscript: [{ kind: "user", text: "看看" }] },
    ]);
    const keys = merged.flatMap((m) => (m.kind === "user" ? [m.feedbackKey] : []));
    expect(keys).toEqual([
      { sessionId: "s1", userTurn: 0 },
      { sessionId: "s1", userTurn: 1 },
      { sessionId: "s2", userTurn: 0 },
    ]);
    // 服务器端下发的是「追加本轮用户行之后的条数 - 1」
    expect(countUserTurns(s1) - 1).toBe(1);
  });

  it("stamps the live user bubble once, never across a divider", () => {
    const msgs: AgentUiMessage[] = [{ kind: "user", text: "a" }, { kind: "divider" }, { kind: "user", text: "b" }];
    const stamped = stampLatestUserTurn(msgs, { sessionId: "s9", userTurn: 0 });
    expect(stamped[2]).toMatchObject({ feedbackKey: { sessionId: "s9", userTurn: 0 } });
    expect(stamped[0]).not.toHaveProperty("feedbackKey");
    expect(stampLatestUserTurn(stamped, { sessionId: "x", userTurn: 5 })).toBe(stamped);
    expect(stampLatestUserTurn([{ kind: "user", text: "a" }, { kind: "divider" }], { sessionId: "x", userTurn: 0 }))
      .toEqual([{ kind: "user", text: "a" }, { kind: "divider" }]);
  });

  it("only asks about finished turns that changed the project or gave a substantive reply", () => {
    const k = (userTurn: number) => ({ sessionId: "s", userTurn });
    const longReply = "这一节的研究空白在于：现有工作多基于单一品种、单季试验，缺少跨年份的稳定性评估。";
    const msgs: AgentUiMessage[] = [
      { kind: "user", text: "研究空白是什么", feedbackKey: k(0) },
      { kind: "observation", tool: "inspect_project", summary: "阶段 2" },
      { kind: "thought", text: longReply },
      { kind: "user", text: "用户已批准大纲", feedbackKey: k(1) },
      { kind: "thought", text: "好的，接下来生成写作蓝图。" },
      { kind: "user", text: "写引言", feedbackKey: k(2) },
      { kind: "observation", tool: "write_section", sectionKey: "introduction" },
      { kind: "user", text: "写方法", feedbackKey: k(3) },
      { kind: "observation", tool: "write_section", error: "bullets 无效" },
      { kind: "user", text: "再总结一下", feedbackKey: k(4) },
      { kind: "summary", summary: { text: longReply, toolCallCount: 0, keyFindings: [] } },
    ];
    const idle = computeTurnFeedbackSlots(msgs, false);
    // 第 1 轮只是确认后短应答、第 3 轮写失败且没回复：都不问
    expect([...idle.before.entries()]).toEqual([
      [3, k(0)],
      [7, k(2)],
    ]);
    expect(idle.tail).toEqual(k(4));
    expect(computeTurnFeedbackSlots(msgs, true).tail).toBeNull();
  });

  it("extracts copyable reply text per turn, stripping exec summary and falling back to thought", () => {
    const k = (userTurn: number) => ({ sessionId: "s", userTurn });
    const thoughtReply = "这一节的研究空白在于：现有工作多基于单一品种、单季试验，缺少跨年份的稳定性评估。";
    const summaryBody = "已完成引言扩写，字数从 1015 字增至 1688 字，补强了稻田特殊性与钝化机制。";
    const msgs: AgentUiMessage[] = [
      { kind: "user", text: "研究空白", feedbackKey: k(0) },
      { kind: "thought", text: thoughtReply },
      { kind: "user", text: "写引言", feedbackKey: k(1) },
      { kind: "observation", tool: "write_section", sectionKey: "introduction" },
      { kind: "user", text: "总结", feedbackKey: k(2) },
      {
        kind: "summary",
        summary: {
          text: `${summaryBody}\n\n执行摘要：\n[write_section] 已写回 introduction`,
          toolCallCount: 1,
          keyFindings: [],
        },
      },
    ];
    const idle = computeTurnFeedbackSlots(msgs, false);
    expect(idle.replyText.get(turnKeyId(k(0)))).toBe(thoughtReply);
    expect(idle.replyText.get(turnKeyId(k(1)))).toBeUndefined();
    expect(idle.replyText.get(turnKeyId(k(2)))).toBe(summaryBody);
  });
});
