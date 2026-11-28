import type { EvidenceClaim } from "@/contracts/data-source";
import type { WritingSSEEvent } from "@/contracts/sse";
import { runWritingPipeline } from "@/app/api/writing/run-pipeline";
import type { WritingGlobalContext } from "@/app/api/writing/types";
import type { WritingInput } from "@/lib/validations";
import {
  collectInvalidCitationNumbers,
  stripEmbeddedBibliography,
  stripOutOfRangeCitations,
} from "@/lib/reference-reorder";
import { normalizeAllCitationFormats } from "@/lib/citation";
import { stripDataClaimTags } from "@/lib/abstract-utils";
import { callAINonStreaming, getAgentModelConfig } from "@/lib/ai";
import { buildRefinerPrompt, buildRefinerSystemPrompt } from "@/lib/prompts";
import {
  buildWritingBusyMessage,
  releaseWritingSlot,
  waitForWritingSlot,
} from "@/lib/writing-concurrency";
import {
  resolveWritePipelineMode,
  shouldAllowWritePatchRefine,
} from "@/lib/agent/writing/write-verify-policy";

export interface AgentRefineContentInput {
  draft: string;
  feedback: string;
  contextText: string;
  maxRefIndex: number;
  projectMode?: "review" | "research";
  userId: string;
  signal: AbortSignal;
  /** shorten：允许删铺陈并按字数区间压缩；expand：补写且不得短于原文；缺省为审稿修正 */
  mode?: "fix" | "shorten" | "expand";
}

export interface AgentRefineContentResult {
  draft: string;
  charCount: number;
}

/** Agent refine_content：复用 Refiner（fix_only 路径） */
export async function runAgentRefineContent(
  input: AgentRefineContentInput,
): Promise<AgentRefineContentResult> {
  const draft = input.draft.trim();
  const feedback = input.feedback.trim();
  if (!draft) throw new Error("draft 不能为空");
  if (!feedback) throw new Error("feedback 不能为空");

  const { keyError } = getAgentModelConfig("refiner");
  if (keyError) throw new Error(keyError);

  const slotAcquired = await waitForWritingSlot(input.signal);
  if (!slotAcquired) {
    throw new Error(buildWritingBusyMessage());
  }

  try {
    const prompt = buildRefinerPrompt({
      contextText: input.contextText || "（无检索上下文）",
      feedback,
      content: draft,
      isFixOnly: true,
      mode: input.mode,
    });

    const correctedText = await callAINonStreaming({
      userId: input.userId,
      provider: getAgentModelConfig("refiner").provider,
      messages: [
        { role: "system", content: buildRefinerSystemPrompt(input.projectMode, input.mode) },
        { role: "user", content: prompt },
      ],
      signal: input.signal,
      timeoutMs: 180_000,
      disableThinking: process.env.WRITING_REFINER_THINKING !== "1",
    });

    if (!correctedText || correctedText.trim().length < 10) {
      throw new Error("Refiner 未返回有效正文");
    }

    let refined = stripDataClaimTags(
      stripEmbeddedBibliography(
        normalizeAllCitationFormats(correctedText.trim()),
      ),
    );
    if (input.maxRefIndex > 0) {
      refined = stripOutOfRangeCitations(refined, input.maxRefIndex);
      const lingering = collectInvalidCitationNumbers(refined, input.maxRefIndex);
      if (lingering.length > 0) {
        refined = stripOutOfRangeCitations(refined, input.maxRefIndex);
      }
    }

    return { draft: refined, charCount: refined.length };
  } finally {
    releaseWritingSlot();
  }
}


export interface AgentWriteSectionInput {
  data: WritingInput;
  context: string;
  dataClaims: EvidenceClaim[];
  globalContext?: WritingGlobalContext;
  userId: string;
  signal: AbortSignal;
  /** 管道内部进度事件实时转发（write_section 进度透传） */
  onWritingEvent?: (event: WritingSSEEvent) => void;
  autoFix?: boolean;
  /** 用户这轮明确要求审查本节 */
  userAskedVerify?: boolean;
}

export interface AgentWriteSectionResult {
  draft: string;
  references: string[];
  verification?: string;
  issueCount: number;
  citationWarnings: number;
  pipelineMode: "fast" | "full";
  /** 未走大模型审查时，是否还允许 WRITE-QA 定向 refine */
  allowPatchRefine: boolean;
}

/** env 优先；否则读 Admin SystemSetting；默认开启 */
async function isAgentWriteAutoFixEnabled(): Promise<boolean> {
  const env = process.env.AGENT_WRITE_AUTO_FIX?.trim().toLowerCase();
  if (env === "0" || env === "false" || env === "off" || env === "no") return false;
  if (env === "1" || env === "true" || env === "on" || env === "yes") return true;
  try {
    const { getSetting } = await import("@/lib/settings");
    const v = (await getSetting("AGENT_WRITE_AUTO_FIX"))?.trim().toLowerCase();
    if (v === "0" || v === "false" || v === "off" || v === "no") return false;
    if (v === "1" || v === "true" || v === "on" || v === "yes") return true;
  } catch {
    /* ignore */
  }
  return true;
}

function collectWritingEvents(
  events: WritingSSEEvent[],
  pipelineMode: "fast" | "full",
): Omit<AgentWriteSectionResult, "allowPatchRefine"> {
  let draft = "";
  let references: string[] = [];
  let verification: string | undefined;
  let citationWarnings = 0;
  let issueCount = 0;

  for (const event of events) {
    if (event.type === "clear_result") {
      draft = "";
      continue;
    }
    if (event.type === "delta") {
      draft += event.content;
      continue;
    }
    if (event.type === "corrected_text") {
      draft = event.text;
      continue;
    }
    if (event.type === "references") {
      references = event.references;
      continue;
    }
    if (event.type === "verification") {
      verification = (verification ?? "") + event.verification;
      continue;
    }
    if (event.type === "review_report") {
      issueCount = event.report.issues.length;
      if (!event.report.passed && event.report.summary) {
        verification = event.report.summary;
      }
      continue;
    }
    if (event.type === "citation_warnings") {
      citationWarnings = event.warnings.length;
    }
  }

  return {
    draft: stripDataClaimTags(stripEmbeddedBibliography(draft.trim())),
    references,
    verification,
    issueCount,
    citationWarnings,
    pipelineMode,
  };
}

/** Agent write_section：总开关开着时按章节表决定是否 LLM 审查；机器质检仍在写回前跑 */
export async function runAgentWriteSection(
  input: AgentWriteSectionInput,
): Promise<AgentWriteSectionResult> {
  const slotAcquired = await waitForWritingSlot(input.signal);
  if (!slotAcquired) {
    throw new Error(buildWritingBusyMessage());
  }

  const events: WritingSSEEvent[] = [];
  const emit = (event: WritingSSEEvent) => {
    events.push(event);
    input.onWritingEvent?.(event);
    if (event.type === "error") {
      throw new Error(event.error);
    }
  };

  const req = new Request("http://agent-internal/api/writing", {
    signal: input.signal,
  });

  const globalAutoFix =
    input.autoFix !== undefined
      ? input.autoFix
      : await isAgentWriteAutoFixEnabled();
  const pipelineMode = resolveWritePipelineMode({
    sectionKey: input.data.section,
    projectMode: input.data.projectMode,
    globalAutoFix,
    explicitAutoFix: input.autoFix,
    requestedPipelineMode: input.data.mode === "full" ? "full" : "fast",
    userAskedVerify: input.userAskedVerify === true,
  });
  const allowPatchRefine = shouldAllowWritePatchRefine({
    pipelineMode,
    globalAutoFix,
    explicitAutoFix: input.autoFix,
  });

  try {
    await runWritingPipeline({
      req,
      data: { ...input.data, mode: pipelineMode },
      context: input.context,
      dataClaims: input.dataClaims,
      globalContext: input.globalContext,
      userId: input.userId,
      emit,
      finishStream: () => undefined,
    });
  } finally {
    releaseWritingSlot();
  }

  return { ...collectWritingEvents(events, pipelineMode), pipelineMode, allowPatchRefine };
}
