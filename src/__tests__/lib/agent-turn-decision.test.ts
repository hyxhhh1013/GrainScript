import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ callAI: vi.fn() }));
vi.mock("@/lib/ai", () => ({ callAI: mocks.callAI }));
vi.mock("@/lib/settings", () => ({ getSetting: async () => null }));

import { snapshotToInitialState } from "@/lib/agent/session/session-snapshot";
import { emptyAgentSessionSnapshot } from "@/contracts/agent-session";
import { applyEntryModeToGoal } from "@/lib/agent/entry-mode";
import {
  appendGoalDecisions,
  fallbackTurnDecision,
  formatTurnTask,
  parseTurnDecision,
  requestTurnDecision,
  stripStaleTurnMessages,
} from "@/lib/agent/core/turn-decision";

describe("turn decision", () => {
  it("parses one task card and ignores surrounding text", () => {
    const card = parseTurnDecision(`好的\n{"action":"write_section","section":"results","subsectionTitle":"3.1 物相","constraints":["基质用 Ba0.79"],"stopAfter":true}`);
    expect(card).toMatchObject({
      action: "write_section",
      section: "results",
      subsectionTitle: "3.1 物相",
      stopAfter: true,
    });
    expect(formatTurnTask(card!)).toContain("【本轮任务】");
    expect(formatTurnTask(card!)).not.toContain("Plan:");
  });

  it("falls back to the named section, not a search chain", () => {
    const card = fallbackTurnDecision({
      goal: "写结果 3.1",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
      nextSection: "introduction",
      nextPath: "1.1 背景",
    });
    expect(card.action).toBe("write_section");
    expect(card.section).toBe("results");
  });

  it("leaves 继续 open even when the next section is known", () => {
    const card = fallbackTurnDecision({
      goal: "继续",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
      nextSection: "results",
      nextPath: "3.1 物相与晶体结构",
      entryMode: "data_ready",
      paperMode: "research",
      claimCount: 0,
    });
    expect(card.action).toBe("open");
    expect(formatTurnTask(card)).toContain("没有指定唯一工具");
    expect(formatTurnTask(card)).toContain("未确认的数字不要写进结果");
    expect(formatTurnTask(card)).not.toContain("write_section");
  });

  it("does not write the introduction just because the entry prefix mentions it", () => {
    const card = fallbackTurnDecision({
      goal: applyEntryModeToGoal("帮我检查该段引言逻辑", "data_ready"),
      decisions: [],
      hasOutline: false,
      hasBlueprint: false,
      entryMode: "data_ready",
      paperMode: "research",
      claimCount: 0,
    });
    expect(card.action).toBe("open");
    expect(formatTurnTask(card)).not.toContain("write_section");
  });

  it("sends a data-reading correction back to ingest, not an outline", async () => {
    mocks.callAI.mockClear();
    const card = fallbackTurnDecision({
      goal: "儿茶素用最下面 mg/g 的数据；12.3 的 CK 为空白，空白不是 0",
      decisions: [],
      hasOutline: false,
      hasBlueprint: false,
    });
    expect(card.action).toBe("ingest_project_data");
    expect(formatTurnTask(card)).toContain("空白不要写成 0");
    expect(formatTurnTask(card)).not.toContain("写一节");
    const decided = await requestTurnDecision({
      goal: card.constraints[1] ?? "空白不是 0",
      decisions: [],
      hasOutline: false,
      hasBlueprint: false,
    });
    expect(decided.source).toBe("fallback");
    expect(decided.decision.action).toBe("ingest_project_data");
    expect(mocks.callAI).not.toHaveBeenCalled();
  });

  it("regenerates the outline when the user says an indicator was not measured", async () => {
    mocks.callAI.mockClear();
    const goal = "【检查点】用户要求修改大纲。意见：游离氨基酸和咖啡碱我没有做";
    const card = fallbackTurnDecision({
      goal,
      decisions: [],
      hasOutline: true,
      hasBlueprint: false,
    });
    expect(card.action).toBe("generate_outline");
    expect(formatTurnTask(card)).toContain("不要再追问");
    const decided = await requestTurnDecision({
      goal,
      decisions: [],
      hasOutline: true,
      hasBlueprint: false,
    });
    expect(decided.source).toBe("fallback");
    expect(decided.decision.action).toBe("generate_outline");
    expect(mocks.callAI).not.toHaveBeenCalled();
  });

  it("asks when a menu digit did not expand", () => {
    expect(fallbackTurnDecision({
      goal: "2",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
      nextSection: "results",
    }).action).toBe("ask_user");
  });

  it("routes external search, citation/duplicate instructions, and named chip with nextPath properly", () => {
    const ext = fallbackTurnDecision({
      goal: "还可以检索外部文献吧",
      decisions: [],
      hasOutline: false,
      hasBlueprint: false,
    });
    expect(ext.action).toBe("open");
    expect(ext.constraints.join("")).toContain("search_external");

    const cite = fallbackTurnDecision({
      goal: "配引用——按本节两句主张补挂对应文献编号",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
    });
    expect(cite.action).toBe("open");

    const dup = fallbackTurnDecision({
      goal: "有重复文献",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
    });
    expect(dup.action).toBe("open");

    const chip = fallbackTurnDecision({
      goal: "写综述正文并保存到当前项目（当前偏薄，建议扩写/补强）",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
      nextSection: "literature_body",
      nextPath: "3.2 释放行为的尺度放大",
    });
    expect(chip.action).toBe("write_section");
    expect(chip.section).toBe("literature_body");
    expect(chip.subsectionTitle).toBe("3.2 释放行为的尺度放大");
  });

  it("records the host formula as a decision", () => {
    const { memory, changed } = appendGoalDecisions(null, "基质用 Ba₀.₇₉Al₁₁O₁₇，不画机理图");
    expect(changed).toBe(true);
    expect(memory?.decisions.map((item) => item.text).join("\n")).toContain("Ba₀.₇₉Al₁₁O₁₇");
    expect(memory?.decisions.map((item) => item.text).join("\n")).toContain("不画机理图");
  });

  it("strips old plans and unfinished-step tails on resume", () => {
    const snap = emptyAgentSessionSnapshot("继续");
    snap.messages = [
      { role: "assistant", content: "Plan:\n1. [running] 检索\n2. [pending] 写结果" },
      { role: "user", content: "【本轮任务】只做这一件事" },
      { role: "user", content: "【本轮约束】没有指定唯一工具。按对话选择。" },
      { role: "user", content: "【系统】旧轮次意图催促，不应残留到新轮次。" },
      {
        role: "assistant",
        content: "结果已写。\n\n——\n还有未完成步骤：再写讨论。可以说「继续」。",
      },
      { role: "user", content: "继续" },
    ];
    const initial = snapshotToInitialState("继续", snap);
    const text = (initial.messages ?? []).map((message) => message.content).join("\n");
    expect(text).not.toContain("Plan:");
    expect(text).not.toContain("【本轮任务】");
    expect(text).not.toContain("【本轮约束】");
    expect(text).not.toContain("还有未完成步骤");
    expect(text).toContain("结果已写。");
    expect(stripStaleTurnMessages(snap.messages)).toHaveLength(2);
  });

  it("short-circuits LLM decision call for open-by-intent kinds (citation/review/abstract)", async () => {
    mocks.callAI.mockClear();
    const decided = await requestTurnDecision({
      goal: "帮我检查一下全文引用有没有错引",
      intentKind: "citation",
      decisions: [],
      hasOutline: false,
      hasBlueprint: false,
    });
    expect(decided.source).toBe("fallback");
    expect(decided.decision.action).toBe("open");
    expect(mocks.callAI).not.toHaveBeenCalled();
  });

  it("uses the model card when JSON parses, otherwise the code fallback", async () => {
    mocks.callAI.mockResolvedValueOnce({
      json: async () => ({
        choices: [{ message: { content: '{"action":"search_knowledge","constraints":[],"stopAfter":true}' } }],
      }),
    });
    const searched = await requestTurnDecision({
      goal: "写结果",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
    });
    expect(searched.decision.action).toBe("search_knowledge");
    expect(searched.source).toBe("llm");
    expect(mocks.callAI.mock.calls[0]?.[0]).toMatchObject({
      provider: "zhipu",
      disableThinking: true,
      timeoutMs: 12_000,
      retries: 0,
    });
    expect(mocks.callAI.mock.calls[0]?.[0]).not.toHaveProperty("model");

    mocks.callAI.mockResolvedValueOnce({
      json: async () => ({ choices: [{ message: { content: "不是 JSON" } }] }),
    });
    const fallback = await requestTurnDecision({
      goal: "写结果",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
    });
    expect(fallback.decision.action).toBe("write_section");
    expect(fallback.decision.section).toBe("results");
    expect(fallback.source).toBe("fallback");
  });

  it("parses structured intent from the decision card and ignores unknown values", () => {
    const withIntent = parseTurnDecision(
      '{"action":"search_knowledge","intent":"literature","constraints":[],"stopAfter":true}',
    );
    expect(withIntent?.intent).toBe("literature");

    const explicitNull = parseTurnDecision(
      '{"action":"open","intent":null,"constraints":[],"stopAfter":true}',
    );
    expect(explicitNull?.intent).toBeNull();

    const omitted = parseTurnDecision(
      '{"action":"open","constraints":[],"stopAfter":true}',
    );
    expect(omitted?.intent).toBeUndefined();

    const invalid = parseTurnDecision(
      '{"action":"open","intent":"nonexistent_kind","constraints":[],"stopAfter":true}',
    );
    expect(invalid?.intent).toBeUndefined();
  });

  it("short-circuits LLM decision call for 补引 and 全做了 without falling back to ask_user", async () => {
    mocks.callAI.mockClear();
    const citeWeave = await requestTurnDecision({
      goal: "补引：把 [3][6][13][14][17][19]–[37][41]–[46] 中相关的挂到正文相应主张上",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
    });
    expect(citeWeave.source).toBe("fallback");
    expect(citeWeave.decision.action).toBe("open");
    expect(mocks.callAI).not.toHaveBeenCalled();

    const doAll = await requestTurnDecision({
      goal: "全做了",
      decisions: [],
      hasOutline: true,
      hasBlueprint: true,
    });
    expect(doAll.source).toBe("fallback");
    expect(doAll.decision.action).toBe("open");
    expect(mocks.callAI).not.toHaveBeenCalled();
  });

  it("extracts generic host formulas without hardcoding a specific material", () => {
    const { memory, changed } = appendGoalDecisions(null, "基质改为 SrAl₂O₄:Eu²⁺");
    expect(changed).toBe(true);
    expect(memory?.decisions.map((item) => item.text).join("\n")).toContain("SrAl₂O₄:Eu²⁺");
  });
});
