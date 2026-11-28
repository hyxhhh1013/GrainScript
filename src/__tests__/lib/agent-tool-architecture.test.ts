import { describe, expect, it } from "vitest";
import { z } from "zod";
import { READ_TOOLS, WRITE_TOOLS } from "@/lib/agent/tools/registry";
import {
  DERIVED_HEAVY_FIGURE_TOOLS,
  DERIVED_PARALLEL_READ_TOOLS,
  DERIVED_PROGRESS_TOOLS,
  TOOL_META,
} from "@/lib/agent/core/tool-meta";
import { toolsDescriptionText } from "@/lib/agent/core/tool-registry";
import { selectToolsForTurn } from "@/lib/agent/core/tool-groups";
import {
  coerceJsonRecord,
  coerceOptionalBoolean,
  coerceOptionalNumber,
  coerceStringArray,
  defineTool,
} from "@/lib/agent/core/define-tool";

describe("agent tool layer architecture", () => {
  const allTools = [...READ_TOOLS, ...WRITE_TOOLS];
  const allNames = new Set(allTools.map((t) => t.name));

  it("TOOL_META 与已挂载工具 100% 一一对齐，无漏登无僵尸", () => {
    const missingInMeta = [...allNames].filter((n) => !TOOL_META[n]);
    const zombieInMeta = Object.keys(TOOL_META).filter((n) => !allNames.has(n));
    expect(missingInMeta).toEqual([]);
    expect(zombieInMeta).toEqual([]);
    expect(DERIVED_PROGRESS_TOOLS.has("build_argument_blueprint")).toBe(false);
    expect(DERIVED_PARALLEL_READ_TOOLS.has("read_figure")).toBe(true);
    expect(DERIVED_PARALLEL_READ_TOOLS.has("read_full_text")).toBe(true);
  });

  it("toolsDescriptionText 输出紧凑的按领域分组索引（不再重复发送长 description）", () => {
    const text = toolsDescriptionText(allTools);
    expect(text.length).toBeLessThan(1200);
    for (const name of allNames) {
      expect(text).toContain(name);
    }
  });

  it("selectToolsForTurn 在纯非图表意图下裁剪 8 个重型作图工具，提到图表词时保留", () => {
    const narrow = selectToolsForTurn(allTools, {
      intentKind: "citation",
      goal: "核查全文引用编号是否越界并修正",
    });
    expect(narrow.length).toBe(allTools.length - DERIVED_HEAVY_FIGURE_TOOLS.size);
    expect(narrow.some((t) => t.name === "generate_chart")).toBe(false);
    expect(narrow.some((t) => t.name === "validate_citations")).toBe(true);

    const withFigureHint = selectToolsForTurn(allTools, {
      intentKind: "citation",
      goal: "修正图2的图注引用并重画柱状图",
    });
    expect(withFigureHint.length).toBe(allTools.length);

    const draftTurn = selectToolsForTurn(allTools, {
      intentKind: "draft",
      goal: "写结果与分析章节",
    });
    expect(draftTurn.length).toBe(allTools.length);
  });

  it("defineTool 与宽容解析器能兼容模型误传的 JSON 字符串与结构化报错", async () => {
    const mockTool = defineTool({
      name: "mock_tool",
      description: "测试工具",
      parameters: {
        type: "object",
        properties: {
          items: { type: "array", description: "列表", items: { type: "string" } },
          count: { type: "number", description: "数量" },
          flag: { type: "boolean", description: "开关" },
          extra: { type: "object", description: "扩展" },
        },
        required: ["items"],
      },
      schema: z.object({
        items: coerceStringArray.pipe(z.array(z.string()).min(1, "至少一项")),
        count: coerceOptionalNumber,
        flag: coerceOptionalBoolean,
        extra: coerceJsonRecord.optional(),
      }),
      safety: "read",
      async execute(params) {
        return { success: true, data: params, summary: "ok" };
      },
    });

    const ctx = {
      userId: "u1",
      signal: new AbortController().signal,
      budget: { maxIterations: 1, currentIteration: 0, maxToolCalls: 1, toolCallCount: 0 },
    };

    const okRes = await mockTool.execute(
      {
        items: '["alpha", "beta"]',
        count: "3",
        flag: "true",
        extra: '{"k": 1}',
      },
      ctx,
    );
    expect(okRes.success).toBe(true);
    expect(okRes.data).toEqual({
      items: ["alpha", "beta"],
      count: 3,
      flag: true,
      extra: { k: 1 },
    });

    const badRes = await mockTool.execute({ items: [] }, ctx);
    expect(badRes.success).toBe(false);
    expect(badRes.error).toContain("mock_tool 参数校验失败");
  });
});
