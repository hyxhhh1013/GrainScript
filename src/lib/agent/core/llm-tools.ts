/**
 * 兼容出口：实现已搬到 `llm-port.ts`。
 * 新代码请注入 `ToolLlmPort`（`agentContext.llm`），不要直接 callAI。
 */
export type { CallWithToolsOptions, ToolLlmPort, ToolLlmRequest } from "@/lib/agent/core/llm-port";
export {
  callAINonStreamingWithTools,
  callAIStreamingWithTools,
  defaultToolLlmPort,
} from "@/lib/agent/core/llm-port";
