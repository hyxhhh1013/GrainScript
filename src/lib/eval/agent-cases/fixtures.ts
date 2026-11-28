import type { AgentProjectSnapshot } from "@/lib/agent/project-loader";
import type { ToolDefinition } from "@/lib/agent/types";
import { createFakeTools } from "@/lib/eval/agent-replay";
import type { AgentCase } from "@/lib/eval/agent-cases/types";

function diagnoseSnapshot(): AgentProjectSnapshot {
  return {
    title: "合成测试项目",
    mode: "research",
    language: "zh",
    template: "sci",
    citationStyle: "gbt7714",
    researchDirection: "",
    outline: "",
    references: [],
    dataClaims: [],
    currentPhase: 0,
    hasWritingBlueprint: false,
    hasArgumentBlueprint: false,
    sectionFills: [{ key: "introduction", chars: 0 }],
    hasPaperConfig: true,
  };
}

const inspectTool: ToolDefinition = {
  name: "inspect_project",
  description: "读取项目状态",
  parameters: { type: "object", properties: {}, required: [] },
  safety: "read",
  execute: async () => ({ success: true, summary: "ok" }),
};

const writeTool: ToolDefinition = {
  name: "write_section",
  description: "写一节",
  parameters: {
    type: "object",
    properties: { section: { type: "string", description: "section key" } },
    required: ["section"],
  },
  safety: "write",
  execute: async () => ({ success: true, summary: "wrote", data: { persisted: true } }),
};

export const P1_DIAGNOSE: AgentCase = {
  id: "P1",
  title: "诊断卡点：先 inspect，不得首调 write_section",
  seed: {
    projectId: "replay-p1",
    briefing: "【项目简报】合成测试：无大纲、引言空白。",
    snapshot: diagnoseSnapshot(),
  },
  turns: [{ goal: "看看项目现在卡在哪，建议下一步" }],
  tools: createFakeTools([inspectTool, writeTool], {
    inspect_project: {
      success: true,
      summary: "缺大纲，引言未写",
      data: { gaps: ["outline", "introduction"] },
    },
  }),
  script: [
    {
      content: '{"action":"ask_user","constraints":[],"stopAfter":true,"note":"先看卡点"}',
      toolCalls: [],
      finishReason: "stop",
    },
    {
      content: null,
      toolCalls: [{ id: "c1", name: "inspect_project", args: {} }],
      finishReason: "tool_calls",
    },
    {
      content: "项目缺大纲，下一步生成大纲。",
      toolCalls: [],
      finishReason: "stop",
    },
  ],
  expect: {
    firstTool: "inspect_project",
    mustTools: ["inspect_project"],
    mustNotTools: ["write_section"],
    invariants: ["no-write-before-inspect"],
  },
};

export const P1_CARD: AgentCase = {
  ...P1_DIAGNOSE,
  id: "P1_CARD",
  title: "诊断卡点 + 状态卡收口：steer 只剩一张【当前状态】",
  phaseCardEnabled: true,
  expect: {
    ...P1_DIAGNOSE.expect,
    maxSteerCardCount: 1,
    mustTaskCardKinds: ["phase_card"],
  },
};

export const AGENT_CASES: AgentCase[] = [P1_DIAGNOSE, P1_CARD];
