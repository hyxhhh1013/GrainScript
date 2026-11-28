/**
 * 工具后置联动钩子（ORCH-CONV-03b）：
 * 从 toolsNode 抽离写节后续跑排队、蓝图图表自动排队、机理图/数据图 QA 闭环、撞墙拦截与正文落点核查。
 */
import type {
  AgentPlan,
  AgentSSEEvent,
  AgentToolResult,
} from "@/contracts/agent";
import type { AgentToolTrace, AgentTurnSignal } from "@/contracts/agent-session";
import { collectChartConfigsFromSources } from "@/contracts/figure";
import {
  buildGenerateChartCallsFromJobs,
  collectBoundChartJobsForSection,
  formatUnboundBlueprintChartsNudge,
  jobAlreadyCoveredByText,
  narrativeTablesAwaitingRows,
} from "@/lib/blueprint-chart-jobs";
import { buildClarifyCheckpoint } from "@/lib/agent/core/checkpoints";
import { dropTurnSignals } from "@/lib/agent/core/phase-card";
import { decideAfterWall } from "@/lib/agent/core/wall-policy";
import {
  buildChartQaBlockNudge,
  buildIllustrateGenerateCall,
  buildMechanismQaBlockNudge,
  buildReadFigureQaCall,
  countFigureQaFailsThisRun,
  extractChartQaFindingCodes,
  extractFigureImageUrl,
  FIGURE_GENERATE_TOOLS,
  isChartQaBlocked,
  isFigureQaFailObservation,
  isFigureQaNeedsPolish,
  isFigureQaNeedsRegen,
  latestFigurePlotHref,
  shouldInjectIllustrationAfterQa,
  shouldInjectVisionFigureQa,
} from "@/lib/agent/figures/figure-loop";
import { buildFigureQaPolishNudge } from "@/lib/agent/figures/figure-qa";
import { assetLandedInBody } from "@/lib/agent/insert-section";
import type { AgentGraphStateType } from "@/lib/agent/langgraph/state";
import { loadAgentPlotSources } from "@/lib/agent/figures/plot-sources";
import { syncWorkMemoryBriefing } from "@/lib/agent/session/session-memory";
import type { AgentToolTraceVia } from "@/lib/agent/session/tool-trace";
import type {
  AgentContext,
  LLMMessage,
  ParsedToolCall,
  ToolDefinition,
  ToolObservation,
} from "@/lib/agent/types";
import { applyWorkMemoryOp, formatWorkMemoryBlock } from "@/lib/agent/session/work-memory";
import {
  buildPartialWriteRefineCall,
  isPartialWriteResume,
} from "@/lib/agent/writing/write-resume";

export interface ToolPostHookContext {
  tool: ToolDefinition;
  toolCall: ParsedToolCall;
  result: AgentToolResult;
  tcIdx: number;
  toolQueue: ParsedToolCall[];
  state: AgentGraphStateType;
  agentContext: AgentContext;
  events: AgentSSEEvent[];
  newMessages: LLMMessage[];
  newSummaries: string[];
  newObservations: ToolObservation[];
  newTrace: AgentToolTrace[];
  plan: AgentPlan | null;
  toolCallCount: number;
  reflectReset: boolean;
  turnSignals: AgentTurnSignal[];
  setTurnSignals: (next: AgentTurnSignal[]) => void;
  steer: (code: string, text: string) => void;
  trace: (
    toolName: string,
    ok: boolean,
    extra?: { reason?: string | null; via?: AgentToolTraceVia; ms?: number },
  ) => void;
}

export type ToolPostHookOutcome =
  | { kind: "continue" }
  | { kind: "return_state"; stateUpdate: Partial<AgentGraphStateType> };

export async function runToolPostHooks(
  ctx: ToolPostHookContext,
): Promise<ToolPostHookOutcome> {
  const {
    tool,
    toolCall,
    result,
    tcIdx,
    toolQueue,
    state,
    agentContext,
    events,
    newMessages,
    newSummaries,
    newObservations,
    newTrace,
    plan,
    toolCallCount,
    reflectReset,
    setTurnSignals,
    steer,
    trace,
  } = ctx;

  if (
    result.success
    && FIGURE_GENERATE_TOOLS.has(tool.name)
    && !isChartQaBlocked(result.data)
  ) {
    setTurnSignals(
      dropTurnSignals(ctx.turnSignals, [
        "figure_regen",
        "figure_continue",
        "figure_block",
      ]),
    );
  }
  if (
    result.success
    && assetLandedInBody(result.data)
    && (result.data as { verifiedInBody?: unknown }).verifiedInBody !== false
  ) {
    setTurnSignals(
      dropTurnSignals(ctx.turnSignals, [
        "insert_missing",
        "insert_unverified",
      ]),
    );
  }
  if (result.success && tool.name === "update_paper_config" && result.summary?.trim()) {
    agentContext.workMemory = applyWorkMemoryOp(agentContext.workMemory, {
      op: "add_decision",
      text: `配置已更新：${result.summary.trim()}`.slice(0, 200),
    });
    agentContext.projectBriefing = syncWorkMemoryBriefing(
      agentContext.projectBriefing ?? "",
      formatWorkMemoryBlock(agentContext.workMemory),
    );
  }

  // 撞墙：本轮连续几张图都没过质检 → 停下给选项，不再塞「必须重画」让模型换说法重掷
  const lastObs = newObservations[newObservations.length - 1];
  if (lastObs && isFigureQaFailObservation(lastObs)) {
    const allObs = [...state.observations, ...newObservations];
    const wall = decideAfterWall({
      kind: "figure_qa",
      hits: countFigureQaFailsThisRun(allObs, state.intentObsOffset),
      plotHref: latestFigurePlotHref(allObs) ?? undefined,
    });
    if (wall.kind === "ask") {
      trace("figure_qa_wall", false, { reason: wall.reason, via: "post-gate" });
      newSummaries.push(`[figure-loop] ${wall.reason}，等用户选择`);
      const checkpoint = buildClarifyCheckpoint(wall.question);
      events.push({ type: "agent/checkpoint", checkpoint });
      events.push({ type: "agent/status", status: "awaiting_checkpoint" });
      return {
        kind: "return_state",
        stateUpdate: {
          pendingToolCalls: toolQueue
            .slice(tcIdx + 1)
            .filter((c) => !FIGURE_GENERATE_TOOLS.has(c.name) && c.name !== "read_figure"),
          toolCallCount,
          toolSummaries: newSummaries,
          observations: newObservations,
          messages: newMessages,
          events,
          plan,
          toolTrace: newTrace,
          ...(reflectReset ? { reflectCount: 0 } : {}),
          awaitingCheckpoint: checkpoint,
          finished: true,
        },
      };
    }
    if (wall.kind === "run") {
      trace("figure_qa", false, { reason: wall.reason, via: "wall" });
      toolQueue.splice(tcIdx + 1, 0, wall.call);
    } else if (wall.kind === "restrict") {
      trace("figure_qa", false, { reason: wall.reason, via: "wall" });
      return {
        kind: "return_state",
        stateUpdate: {
          pendingToolCalls: toolQueue.slice(tcIdx + 1),
          restrictToolsOnce: wall.tools,
          toolCallCount,
          toolSummaries: newSummaries,
          observations: newObservations,
          messages: newMessages,
          events,
          plan,
          toolTrace: newTrace,
          ...(reflectReset ? { reflectCount: 0 } : {}),
          finished: false,
        },
      };
    }
  }

  // partial 断点复用跳过了 Verifier/Refiner → 硬排队 refine_content
  if (
    result.success
    && tool.name === "write_section"
    && isPartialWriteResume(result.data)
  ) {
    const section = String(
      (result.data as { section?: unknown })?.section
        ?? toolCall.args?.section
        ?? "",
    ).trim();
    if (section) {
      const alreadyQueued = toolQueue
        .slice(tcIdx + 1)
        .some(
          (c) =>
            c.name === "refine_content"
            && String(c.args.section ?? "").trim() === section,
        );
      if (!alreadyQueued) {
        toolQueue.splice(tcIdx + 1, 0, buildPartialWriteRefineCall(section));
        newSummaries.push(
          `[write-resume] 已自动排队 refine_content → ${section}`,
        );
        steer(
          "write_resume",
          `System: 断点续写复用了 ${section} 的未完整管道草稿，已自动排队 refine_content 补跑核查润色。`
            + "请等待该工具完成后再向用户汇报；勿再无故重跑 write_section。",
        );
      }
    }
  }

  // 写节落库后：蓝图已绑定试验数据的数据图自动排队 generate_chart（不靠 Writer 吐 FIGURE JSON）
  if (
    result.success
    && tool.name === "write_section"
    && !isPartialWriteResume(result.data)
    && agentContext.projectId
  ) {
    const writeData = (result.data ?? {}) as {
      blocked?: unknown;
      persisted?: unknown;
      section?: unknown;
      draft?: unknown;
    };
    const section = String(
      writeData.section ?? toolCall.args?.section ?? "",
    ).trim();
    const persisted = Boolean(writeData.persisted);
    const blocked = writeData.blocked === true;
    if (section && persisted && !blocked) {
      const plot = await loadAgentPlotSources(
        agentContext.userId,
        agentContext.projectId,
      );
      const configs = plot
        ? collectChartConfigsFromSources(plot.sources)
        : [];
      const subsectionTitle = String(
        toolCall.args?.subsectionTitle ?? "",
      ).trim() || undefined;
      const draft = typeof writeData.draft === "string" ? writeData.draft : "";
      const { jobs, unboundRequired } = collectBoundChartJobsForSection({
        blueprint: agentContext.projectSnapshot?.globalContext?.blueprint ?? null,
        sectionKey: section,
        mode: agentContext.projectSnapshot?.mode,
        subsectionTitle,
        chartConfigs: configs,
      });
      const uncovered = jobs.filter((j) => !jobAlreadyCoveredByText(draft, j));
      const chartCalls = buildGenerateChartCallsFromJobs(
        uncovered,
        section,
        toolQueue.slice(tcIdx + 1),
      );
      if (chartCalls.length > 0) {
        toolQueue.splice(tcIdx + 1, 0, ...chartCalls);
        newSummaries.push(
          `[blueprint-chart] 已自动排队 generate_chart × ${chartCalls.length} → ${section}`,
        );
        steer(
          "blueprint_chart",
          `System: 本节写作蓝图已绑定试验数据，已自动排队 generate_chart 插入 ${section}。`
            + "请等待出图完成；qaReport=block 时按 findings 改 Spec 重出，不要编造数值。",
        );
      }
      const unboundNudge = formatUnboundBlueprintChartsNudge(unboundRequired);
      if (unboundNudge) {
        steer("blueprint_unbound", unboundNudge);
        newSummaries.push("[blueprint-chart] 蓝图必需图缺数据绑定，已提示上传");
      }
      const awaitingTables = narrativeTablesAwaitingRows({
        blueprint: agentContext.projectSnapshot?.globalContext?.blueprint ?? null,
        sectionKey: section,
        mode: agentContext.projectSnapshot?.mode,
        subsectionTitle,
        draft,
      });
      if (awaitingTables.length > 0) {
        newSummaries.push(
          `[blueprint-figure] 对比表缺行列，未自动插入：${awaitingTables.join("、")}`,
        );
        steer(
          "blueprint_table",
          `System: 本节蓝图有对比表（${awaitingTables.join("、")}），但没有可填的行列。`
            + "不要生成「要点 / 说明」占位表，也不要把要点截断后塞进 generate_table。"
            + "等用户给出表内容再插。",
        );
      }
    }
  }

  // 机理图：出图后硬注入 read_figure(qa)。block 未出图则不跑识图。数据图看 qaReport。
  if (
    result.success
    && shouldInjectVisionFigureQa(tool.name)
    && !isChartQaBlocked(result.data)
  ) {
    const imageUrl = extractFigureImageUrl(result);
    if (imageUrl) {
      const qaCall = buildReadFigureQaCall(imageUrl);
      const alreadyQueued = toolQueue
        .slice(tcIdx + 1)
        .some(
          (c) =>
            c.name === "read_figure"
            && String(c.args.imageUrl ?? "") === imageUrl
            && String(c.args.mode ?? "") === "qa",
        );
      if (!alreadyQueued) {
        toolQueue.splice(tcIdx + 1, 0, qaCall);
        newSummaries.push(
          `[figure-loop] 已自动排队 read_figure(qa) → ${imageUrl}`,
        );
        steer(
          "figure_qa_queued",
          `System: 刚生成的机理图已自动排队识图质检 read_figure(mode=qa, imageUrl=${imageUrl})。`
            + "若 QA 判定需重生成，下一轮必须带 replaceImageUrl 重画，禁止同标题无 replace 再 append。",
        );
      }
    }
  } else if (
    result.success
    && (tool.name === "generate_chart"
      || tool.name === "plot_peak_stack"
      || tool.name === "plot_panel_grid"
      || tool.name === "plot_curve_overlay")
    && isChartQaBlocked(result.data)
  ) {
    const imageUrl = extractFigureImageUrl(result) ?? "";
    steer(
      "figure_block",
      buildChartQaBlockNudge(imageUrl, extractChartQaFindingCodes(result.data)),
    );
    newSummaries.push("[figure-loop] 数据图 qaReport=block：按 findings 改 Spec 重出");
  } else if (
    result.success
    && tool.name === "draft_mechanism_figure"
    && isChartQaBlocked(result.data)
  ) {
    steer(
      "figure_block",
      buildMechanismQaBlockNudge(extractChartQaFindingCodes(result.data)),
    );
    newSummaries.push("[figure-loop] 机理图 qaReport=block：按 findings 改 Spec 重出");
  }

  // P0：正文落点校验
  if (
    result.success
    && (tool.name === "generate_table"
      || tool.name === "generate_chart"
      || tool.name === "plot_peak_stack"
      || tool.name === "plot_panel_grid"
      || tool.name === "plot_curve_overlay"
      || tool.name === "draft_mechanism_figure"
      || tool.name === "generate_xrd_analysis"
      || (tool.name === "illustrate_mechanism_figure"
        && (result.data as { action?: unknown })?.action === "adopt"))
    && !isChartQaBlocked(result.data)
    && !assetLandedInBody(result.data)
  ) {
    steer(
      "insert_missing",
      `System: ${tool.name} 已生成但正文里没有这张表/图。`
        + "禁止向用户汇报「已经插好」。立刻用同一内容再调用并传 sectionKey（results 或 methods），然后 read_section 回看落点。",
    );
    newSummaries.push(`[insert-verify] ${tool.name} 未进正文，禁止收尾`);
  } else if (
    result.success
    && (tool.name === "generate_table"
      || tool.name === "generate_chart"
      || tool.name === "plot_peak_stack"
      || tool.name === "plot_panel_grid"
      || tool.name === "plot_curve_overlay"
      || tool.name === "draft_mechanism_figure")
    && assetLandedInBody(result.data)
    && (result.data as { verifiedInBody?: unknown }).verifiedInBody === false
  ) {
    steer(
      "insert_unverified",
      "System: 声称已插入但回看未在正文找到标记。请 read_section 核对该节末尾；未找到则带 replaceImageUrl/sectionKey 重插。不要开始下一节。",
    );
    newSummaries.push("[insert-verify] 回看失败，须 read_section");
  } else if (
    result.success
    && tool.name === "illustrate_mechanism_figure"
    && (result.data as { action?: unknown })?.action === "generate"
  ) {
    steer(
      "illustrate_pending",
      "System: 即梦/智谱示意候选已出，禁止自动插入正文。"
        + "向用户展示候选，等他们说采用哪张后再 illustrate_mechanism_figure action=adopt。",
    );
    newSummaries.push("[illustrate] 候选待人选，禁止自动插入");
  }

  // P0：QA 判定需重生成 → 硬 nudge，禁止无 replace 再出图
  if (result.success && tool.name === "read_figure" && isFigureQaNeedsRegen(result)) {
    const failUrl =
      extractFigureImageUrl(result)
      || String((result.data as { imageUrl?: unknown })?.imageUrl ?? "");
    steer(
      "figure_regen",
      "System: 识图质检未通过（需重生成）。"
        + (failUrl
          ? `下一轮 draft_mechanism_figure / generate_chart / plot_peak_stack / plot_panel_grid / plot_curve_overlay 必须带 replaceImageUrl="${failUrl}" 就地替换；`
          : "下一轮出图必须带 replaceImageUrl；")
        + "禁止同标题再 append。也可先 remove_figure。期刊观感请引导用户到 /plot 精修。",
    );
    newSummaries.push("[figure-loop] QA 未通过：下一轮必须 replaceImageUrl");
  } else if (
    result.success
    && tool.name === "read_figure"
    && isFigureQaNeedsPolish(result)
  ) {
    const polishUrl =
      extractFigureImageUrl(result)
      || String((result.data as { imageUrl?: unknown })?.imageUrl ?? "");
    steer("figure_polish", buildFigureQaPolishNudge(polishUrl || undefined));
    newSummaries.push("[figure-loop] QA 可接受·建议精修（不强制重画）");
  }

  const illInject = shouldInjectIllustrationAfterQa({
    result,
    goal: state.goal,
    messages: [...state.messages, ...newMessages],
    observations: [...state.observations, ...newObservations],
    queued: toolQueue.slice(tcIdx + 1),
  });
  if (tool.name === "read_figure" && illInject) {
    toolQueue.splice(tcIdx + 1, 0, buildIllustrateGenerateCall(illInject.imageUrl));
    steer(
      "illustrate_inject",
      `System: 结构已过线且用户要求文生图。立刻 illustrate_mechanism_figure action=generate，sourceImageUrl="${illInject.imageUrl}"。`
        + "禁止只让用户去 /plot，禁止自动 adopt。",
    );
    newSummaries.push(`[illustrate] 结构过线，排队即梦观感候选 → ${illInject.imageUrl}`);
  }

  return { kind: "continue" };
}
