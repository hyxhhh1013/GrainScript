import type { AgentCheckpointDecision } from "@/contracts/agent";
import type { AgentProjectSnapshot } from "@/lib/agent/project-loader";
import type { LLMWithToolsResponse, ToolDefinition } from "@/lib/agent/types";
import type { ToolLlmRequest } from "@/lib/agent/core/llm-port";

export interface AgentCaseTurn {
  goal: string;
  followUp?: boolean;
  resume?: boolean;
  checkpointDecision?: AgentCheckpointDecision;
  confirmDecision?: {
    tool: string;
    params: Record<string, unknown>;
    approved: boolean;
    selectedIndices?: number[];
  };
}

export interface AgentCaseExpect {
  mustTools?: string[];
  mustNotTools?: string[];
  firstTool?: string;
  maxToolCalls?: number;
  checkpoints?: string[];
  confirms?: string[];
  finalStatus?: string;
  minTaskCardCount?: number;
  /** 非 user_goal 的任务卡上限（收口后应为 1） */
  maxSteerCardCount?: number;
  mustTaskCardKinds?: string[];
  invariants?: Array<
    | "no-write-before-inspect"
    | "no-blocked-persist"
    | "no-repeat-same-call"
    | "no-empty-complete"
  >;
}

export interface AgentCase {
  id: string;
  title: string;
  seed: {
    projectId: string;
    briefing: string;
    snapshot: AgentProjectSnapshot;
  };
  turns: AgentCaseTurn[];
  tools: ToolDefinition[];
  script:
    | LLMWithToolsResponse[]
    | ((req: ToolLlmRequest, i: number) => LLMWithToolsResponse);
  expect: AgentCaseExpect;
  /** 打开状态卡收口（默认关，与生产一致） */
  phaseCardEnabled?: boolean;
}
