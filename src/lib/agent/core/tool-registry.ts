import type { ToolDefinition, ToolDomain } from "@/lib/agent/types";
import { getToolDomain, TOOL_DOMAIN_LABELS } from "@/lib/agent/core/tool-meta";

export function registerTools(tools: ToolDefinition[]): ToolDefinition[] {
  const names = new Set<string>();
  for (const tool of tools) {
    if (names.has(tool.name)) {
      throw new Error(`Duplicate tool name: ${tool.name}`);
    }
    names.add(tool.name);
  }
  return tools;
}

export function toolsToOpenAISchema(tools: ToolDefinition[]) {
  return tools.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

const DOMAIN_ORDER: readonly ToolDomain[] = [
  "project",
  "literature",
  "writing",
  "figure",
  "review",
  "memory",
];

/**
 * 紧凑的按领域分组工具索引（供 System Prompt 导航）。
 * 完整描述与参数由 function calling `tools` 参数承载，避免重复发送 46 份长描述浪费 token。
 */
export function toolsDescriptionText(tools: ToolDefinition[]): string {
  const buckets = new Map<ToolDomain, string[]>();
  for (const t of tools) {
    const domain = t.meta?.domain ?? getToolDomain(t.name);
    const list = buckets.get(domain);
    if (list) list.push(t.name);
    else buckets.set(domain, [t.name]);
  }
  const lines: string[] = [];
  for (const domain of DOMAIN_ORDER) {
    const names = buckets.get(domain);
    if (!names || names.length === 0) continue;
    lines.push(`- ${TOOL_DOMAIN_LABELS[domain]}：${names.join(", ")}`);
  }
  return lines.join("\n");
}

export function findTool(
  tools: ToolDefinition[],
  name: string,
): ToolDefinition | undefined {
  return tools.find((t) => t.name === name);
}

export function parseToolArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (raw && typeof raw === "object") {
    return raw as Record<string, unknown>;
  }
  return {};
}
