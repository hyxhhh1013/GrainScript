import {
  isAgentWritingSectionKey,
  type AgentWritingSectionKey,
} from "@/lib/agent/writing/writing-sections";

/** 大模型审查+再改：always 必做；skip 只出初稿；research 仅研究型做 */
export type SectionLlmVerify = "always" | "skip" | "research";

export const SECTION_LLM_VERIFY: Record<AgentWritingSectionKey, SectionLlmVerify> = {
  abstract: "always",
  introduction: "skip",
  background: "skip",
  literature_body: "skip",
  methods: "research",
  results: "always",
  discussion: "always",
  conclusion: "always",
};

export function sectionWantsLlmVerify(
  sectionKey: string,
  projectMode?: string | null,
): boolean {
  if (!isAgentWritingSectionKey(sectionKey)) return true;
  const rule = SECTION_LLM_VERIFY[sectionKey];
  if (rule === "always") return true;
  if (rule === "skip") return false;
  return projectMode === "research";
}

export function userAskedSectionLlmVerify(text: string): boolean {
  return /审查这一节|审查本节|审查这一章|核对这一节|核查这一节|提交审查/.test(text);
}

export function resolveWritePipelineMode(input: {
  sectionKey: string;
  projectMode?: string | null;
  globalAutoFix: boolean;
  explicitAutoFix?: boolean;
  requestedPipelineMode?: "fast" | "full";
  userAskedVerify?: boolean;
}): "fast" | "full" {
  if (
    input.requestedPipelineMode === "full"
    || input.explicitAutoFix === true
    || input.userAskedVerify
  ) {
    return "full";
  }
  if (input.explicitAutoFix === false) return "fast";
  if (!input.globalAutoFix) return "fast";
  return sectionWantsLlmVerify(input.sectionKey, input.projectMode) ? "full" : "fast";
}

export function shouldAllowWritePatchRefine(input: {
  pipelineMode: "fast" | "full";
  globalAutoFix: boolean;
  explicitAutoFix?: boolean;
}): boolean {
  if (input.pipelineMode === "full") return false;
  if (input.explicitAutoFix === false) return false;
  return input.globalAutoFix || input.explicitAutoFix === true;
}
