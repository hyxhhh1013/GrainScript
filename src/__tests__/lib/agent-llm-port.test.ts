import { describe, expect, it } from "vitest";
import { createScriptedPort } from "@/lib/eval/agent-replay";
import { requestTurnDecision } from "@/lib/agent/core/turn-decision";
import { parseToolArguments } from "@/lib/agent/core/llm-port";

describe("ToolLlmPort injection", () => {
  it("requestTurnDecision uses injected port and never hits the network", async () => {
    const port = createScriptedPort([
      {
        content: '{"action":"search_knowledge","constraints":[],"stopAfter":true}',
        toolCalls: [],
        finishReason: "stop",
      },
    ]);
    const result = await requestTurnDecision(
      {
        goal: "写结果",
        decisions: [],
        hasOutline: true,
        hasBlueprint: true,
      },
      port,
    );
    expect(result.source).toBe("llm");
    expect(result.decision.action).toBe("search_knowledge");
    expect(port.calls).toHaveLength(1);
    expect(port.calls[0]?.messages[0]?.content).toContain("决策层");
  });

  it("throws a readable error when the script is exhausted", async () => {
    const port = createScriptedPort([]);
    await expect(port.complete({ messages: [] })).rejects.toThrow("期望第 1 次调用，但脚本只有 0 步");
  });
});

describe("parseToolArguments", () => {
  it("parses valid JSON objects and allows empty string for zero-arg tools", () => {
    expect(parseToolArguments('{"section":"introduction"}')).toEqual({
      args: { section: "introduction" },
    });
    expect(parseToolArguments("")).toEqual({ args: {} });
    expect(parseToolArguments("   ")).toEqual({ args: {} });
  });

  it("surfaces parseError instead of silently returning {} on malformed JSON", () => {
    const bad = parseToolArguments('{"section": "intro"');
    expect(bad.args).toEqual({});
    expect(bad.parseError).toContain("JSON 解析失败");
    expect(bad.parseError).toContain('{"section": "intro"');
  });

  it("rejects non-object JSON payloads such as arrays", () => {
    const arr = parseToolArguments("[1, 2, 3]");
    expect(arr.args).toEqual({});
    expect(arr.parseError).toContain("JSON 对象");
  });
});
