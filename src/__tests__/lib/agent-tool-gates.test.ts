import { describe, expect, it } from "vitest";
import {
  evaluatePostGates,
  evaluatePreGates,
} from "@/lib/agent/langgraph/tool-gates";
import type {
  PostGateInput,
  PreGateInput,
} from "@/lib/agent/langgraph/tool-gates";
import type { AgentGraphStateType } from "@/lib/agent/langgraph/state";
import type { AgentContext, ToolDefinition } from "@/lib/agent/types";

function makeTool(name: string, safety: ToolDefinition["safety"] = "read"): ToolDefinition {
  return {
    name,
    description: name,
    parameters: { type: "object", properties: {}, required: [] },
    safety,
    execute: async () => ({ success: true as const }),
  };
}

function makeCtx(): AgentContext {
  return {
    userId: "u1",
    projectId: "p1",
    signal: new AbortController().signal,
    budget: { maxIterations: 32, currentIteration: 0, maxToolCalls: 64, toolCallCount: 0 },
  };
}

function makeState(overrides: Partial<AgentGraphStateType> = {}): AgentGraphStateType {
  return { goal: "写引言", approvedCheckpointKinds: [], ...overrides } as AgentGraphStateType;
}

function makePreInput(overrides: Partial<PreGateInput> = {}): PreGateInput {
  return {
    tool: makeTool("list_references"),
    params: {},
    state: makeState(),
    agentContext: makeCtx(),
    recentObservations: [],
    ...overrides,
  };
}

function makePostInput(overrides: Partial<PostGateInput> = {}): PostGateInput {
  return {
    tool: makeTool("write_section", "write"),
    result: { success: true, summary: "完成" },
    state: makeState(),
    agentContext: makeCtx(),
    ...overrides,
  };
}

describe("evaluatePreGates", () => {
  it("正常只读工具全链放行", () => {
    expect(evaluatePreGates(makePreInput())).toEqual({ ok: true });
  });

  it("修改蓝图期间拒绝 write_section，批准后放行", () => {
    const revise = evaluatePreGates(makePreInput({
      tool: makeTool("write_section", "write"),
      state: makeState({
        messages: [
          { role: "user", content: "【检查点】用户要求修改写作蓝图。意见：配图精简。请先沟通或重新 generate_writing_blueprint，改完再请用户确认。" },
          { role: "user", content: "【本轮任务】只做这一件事，做完停下。\n写一节：background。" },
        ],
      }),
    }));
    expect(revise.ok).toBe(false);
    if (!revise.ok) expect(revise.error).toContain("generate_writing_blueprint");

    const regen = evaluatePreGates(makePreInput({
      tool: makeTool("generate_writing_blueprint", "write"),
      state: makeState({
        messages: [
          { role: "user", content: "【检查点】用户要求修改写作蓝图。请先沟通或重新 generate_writing_blueprint。" },
        ],
      }),
    }));
    expect(regen.ok).toBe(true);

    const approved = evaluatePreGates(makePreInput({
      tool: makeTool("write_section", "write"),
      state: makeState({
        messages: [
          { role: "user", content: "【检查点】用户要求修改写作蓝图。" },
          { role: "user", content: "【检查点】用户已批准写作蓝图。按蓝图这一批写。" },
        ],
      }),
    }));
    expect(approved.ok).toBe(true);
  });

  it("连读同一章节 / 附件 / 检索均正常放行", () => {
    expect(
      evaluatePreGates(makePreInput({ tool: makeTool("read_section"), params: { section: "introduction" } })),
    ).toEqual({ ok: true });
    expect(
      evaluatePreGates(makePreInput({ tool: makeTool("read_attachment"), params: { fileId: "att-1", offset: 8000 } })),
    ).toEqual({ ok: true });
    expect(
      evaluatePreGates(makePreInput({ tool: makeTool("search_knowledge"), params: { query: "q" } })),
    ).toEqual({ ok: true });
  });

  it("QA 未通过后出图无 replaceImageUrl → reject", () => {
    const v = evaluatePreGates(
      makePreInput({
        tool: makeTool("draft_mechanism_figure", "write"),
        params: { title: "机理图", kind: "flow" },
        recentObservations: [
          {
            tool: "read_figure",
            success: true,
            data: {
              needsRegen: true,
              imageUrl: "/api/charts/old.png",
              mode: "qa",
            },
          },
        ],
      }),
    );
    expect(v).toMatchObject({ ok: false, kind: "reject" });
    if (!v.ok && v.kind === "reject") {
      expect(v.error).toMatch(/replaceImageUrl/);
    }
  });

  it("QA 未通过但带 replaceImageUrl → 放行 figureReplaceGate", () => {
    const v = evaluatePreGates(
      makePreInput({
        tool: makeTool("draft_mechanism_figure", "write"),
        params: {
          title: "机理图",
          kind: "flow",
          replaceImageUrl: "/api/charts/old.png",
        },
        recentObservations: [
          {
            tool: "read_figure",
            success: true,
            data: {
              needsRegen: true,
              imageUrl: "/api/charts/old.png",
              mode: "qa",
            },
          },
        ],
      }),
    );
    // 可能仍被意图/先读后写等门禁挡住，但不应是 replace 门禁
    if (!v.ok && v.kind === "reject") {
      expect(v.error).not.toMatch(/质检未通过/);
    }
  });

  it("备文献可以先 search_external", () => {
    const v = evaluatePreGates(
      makePreInput({
        tool: makeTool("search_external"),
        params: { query: "pyrolysis" },
        state: makeState({ goal: "检索并导入相关文献", intentKind: "literature" }),
      }),
    );
    expect(v).toEqual({ ok: true });
  });

  it("同批尚未 search_knowledge 也放行 search_external", () => {
    const v = evaluatePreGates(
      makePreInput({
        tool: makeTool("search_external"),
        params: { query: "pyrolysis" },
        state: makeState({
          goal: "检索并导入相关文献",
          intentKind: "literature",
          observations: [],
        }),
        recentObservations: [{ tool: "search_knowledge", success: true }],
      }),
    );
    expect(v).toEqual({ ok: true });
  });

  it("上一轮已成功 search_knowledge 后允许 search_external", () => {
    const v = evaluatePreGates(
      makePreInput({
        tool: makeTool("search_external"),
        params: { query: "pyrolysis" },
        state: makeState({
          goal: "检索并导入相关文献",
          intentKind: "literature",
          observations: [{ tool: "search_knowledge", success: true }],
        }),
        recentObservations: [{ tool: "search_knowledge", success: true }],
      }),
    );
    expect(v.ok).toBe(true);
  });

  it("本地库已命中后仍可再 search_knowledge", () => {
    const v = evaluatePreGates(
      makePreInput({
        tool: makeTool("search_knowledge"),
        params: { query: "biochar" },
        state: makeState({
          goal: "检索并导入相关文献",
          intentKind: "literature",
          observations: [{
            tool: "search_knowledge",
            success: true,
            data: { fileCount: 12 },
          }],
        }),
      }),
    );
    expect(v).toEqual({ ok: true });
  });
});

describe("evaluatePostGates", () => {
  it("正常结果 → ok", () => {
    expect(evaluatePostGates(makePostInput())).toEqual({ ok: true });
  });

  it("ask_user 返回 needClarification → clarify checkpoint", () => {
    const v = evaluatePostGates(
      makePostInput({
        tool: makeTool("ask_user"),
        result: { success: true, data: { needClarification: true, question: "哪部分？" } },
      }),
    );
    expect(v).toMatchObject({ ok: false, kind: "checkpoint" });
    if (!v.ok && v.kind === "checkpoint") {
      expect(v.checkpoint.kind).toBe("clarify");
      // clarify 检查点不更新 plan 焦点（原行为），updateFocus 必须缺省
      expect(v.updateFocus).toBeUndefined();
    }
  });

  it("配置未确认时 generate_outline 停在配置问答", () => {
    const v = evaluatePostGates(
      makePostInput({
        tool: makeTool("generate_outline"),
        state: makeState({ goal: "生成大纲" }),
        agentContext: {
          ...makeCtx(),
          projectSnapshot: { hasPaperConfig: false } as AgentContext["projectSnapshot"],
        },
        result: { success: true, data: { persisted: true, preview: "1. 引言" } },
      }),
    );
    expect(v).toMatchObject({ ok: false, kind: "checkpoint" });
    if (!v.ok && v.kind === "checkpoint") {
      expect(v.checkpoint.kind).toBe("config_confirm");
    }
  });

  it("全文目标下未批准的 generate_outline → outline checkpoint", () => {
    const v = evaluatePostGates(
      makePostInput({
        tool: makeTool("generate_outline"),
        state: makeState({ goal: "整篇论文从零开始写" }),
        result: { success: true, summary: "大纲已生成", data: { persisted: true, preview: "1. 引言" } },
      }),
    );
    expect(v).toMatchObject({ ok: false, kind: "checkpoint" });
    if (!v.ok && v.kind === "checkpoint") {
      expect(v.checkpoint.kind).toBe("outline_approve");
      // outline 批准需同步 plan 焦点
      expect(v.updateFocus).toBe(true);
    }
  });

  it("新写回大纲即使曾批准过 → 再弹 outline checkpoint", () => {
    const v = evaluatePostGates(
      makePostInput({
        tool: makeTool("generate_outline"),
        state: makeState({ goal: "整篇论文从零开始写", approvedCheckpointKinds: ["outline_approve"] }),
        result: { success: true, data: { persisted: true } },
      }),
    );
    expect(v).toMatchObject({ ok: false, kind: "checkpoint" });
    if (!v.ok && v.kind === "checkpoint") {
      expect(v.checkpoint.kind).toBe("outline_approve");
    }
  });

  it("普通目标写回大纲 → outline checkpoint", () => {
    const v = evaluatePostGates(
      makePostInput({
        tool: makeTool("generate_outline"),
        state: makeState({ goal: "生成大纲" }),
        result: { success: true, data: { persisted: true, preview: "## 引言" } },
      }),
    );
    expect(v).toMatchObject({ ok: false, kind: "checkpoint" });
    if (!v.ok && v.kind === "checkpoint") {
      expect(v.checkpoint.kind).toBe("outline_approve");
    }
  });

  it("outline checkpoint uses full outline field over short preview", () => {
    const v = evaluatePostGates(
      makePostInput({
        tool: makeTool("generate_outline"),
        state: makeState({ goal: "生成大纲" }),
        result: {
          success: true,
          data: { persisted: true, preview: "短", outline: "## 摘要\n完整大纲正文" },
        },
      }),
    );
    expect(v).toMatchObject({ ok: false, kind: "checkpoint" });
    if (!v.ok && v.kind === "checkpoint") {
      expect(v.checkpoint.preview).toContain("完整大纲正文");
    }
  });

  it("写作蓝图写回后弹检查点", () => {
    const v = evaluatePostGates(
      makePostInput({
        tool: makeTool("generate_writing_blueprint"),
        state: makeState({ goal: "整篇论文从零开始写" }),
        result: {
          success: true,
          summary: "已写回写作蓝图",
          data: { persisted: true, preview: "# 主张\n## 各节要点\n### 引言" },
        },
      }),
    );
    expect(v).toMatchObject({ ok: false, kind: "checkpoint" });
    if (!v.ok && v.kind === "checkpoint") {
      expect(v.checkpoint.kind).toBe("blueprint_approve");
    }
  });

  it("只读无进展不再熔断停轮", () => {
    const input = makePostInput({
      tool: makeTool("verify_content"),
      result: { success: true, summary: "未改动" },
    });
    for (let i = 0; i < 6; i++) {
      expect(evaluatePostGates(input)).toEqual({ ok: true });
    }
  });
});
