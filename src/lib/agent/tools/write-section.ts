import type { AgentActiveWrite } from "@/contracts/agent-session";
import type { EvidenceClaim } from "@/contracts/data-source";
import { shouldPersistWritingDraft } from "@/contracts/writing-qa";
import { resolveWritingDraftContext } from "@/contracts/writing";
import { persistAgentDraft } from "@/lib/agent/project-persist";
import { getAgentProjectSnapshot } from "@/lib/agent/project-refresh";
import {
  createWriteProgressState,
  translateWritingEventToProgress,
} from "@/lib/agent/writing/writing-progress";
import { runAgentWriteSection } from "@/lib/agent/writing/writing-runner";
import { userAskedSectionLlmVerify } from "@/lib/agent/writing/write-verify-policy";
import {
  AGENT_WRITING_SECTIONS,
  isAgentWritingSectionKey,
  parsePersistToProject,
} from "@/lib/agent/writing/writing-sections";
import {
  ACTIVE_WRITE_PATCH_MIN_MS,
  applyWritingEventToDraftAcc,
  buildWriteAttemptKey,
  clipActiveWriteDraft,
  evaluateWriteResume,
} from "@/lib/agent/writing/write-resume";
import {
  blueprintOrderSkipError,
  bodyCoversSubsectionTitle,
  coerceBlueprintSectionKey,
  multiSubsectionWriteError,
  prepareAgentWriteBlueprintContext,
} from "@/lib/agent/hitl/blueprint-write-context";
import { manuscriptSubsectionTitle } from "@/lib/writing-merge";
import { auditBoundProjectManuscript } from "@/lib/agent/writing/manuscript-audit";
import { formatProjectBibliographyBlock } from "@/lib/agent/bibliography-index";
import {
  compileSectionSpec,
  type CompileSectionSpecResult,
} from "@/lib/agent/writing/section-compiler";
import {
  bindSectionEvidence,
  boundRefNumbers,
  evidenceUnboundFinding,
  type BindSectionEvidenceResult,
} from "@/lib/agent/writing/evidence-binder";
import type { AgentContext, ToolDefinition } from "@/lib/agent/types";
import type { AgentProjectSnapshot } from "@/lib/agent/project-loader";
import {
  assessDataFoundation,
  resultsWriteBlockMessage,
  shouldBlockResultsWrite,
} from "@/lib/agent/data-foundation";
import { loadAgentPlotSources } from "@/lib/agent/figures/plot-sources";
import {
  appendQaNoteToSummary,
  evaluateSectionWritingQa,
} from "@/lib/agent/writing/writing-qa-run";
import { applyWritingPatches } from "@/lib/agent/writing/writing-patches";
import {
  appendPatchNoteToSummary,
  repairSectionDraft,
} from "@/lib/agent/writing/writing-patch-run";
import {
  buildSpecWriterDraft,
  describeSectionSpecRejection,
  parseWriteBullets,
  parseWriteSectionSpec,
  type WriteSpecSource,
} from "@/lib/agent/writing/spec-write-context";
import { getAgentModelConfig } from "@/lib/ai";
import { isSoftGroundable } from "@/lib/reference-evidence";
import { isSectionValidForMode } from "@/lib/section-registry";
import type { WritingInput } from "@/lib/validations";
import {
  mergePackWithSlimEvidence,
  mergeRagSourceIds,
  readingPackIndices,
  readingPackSourceKeys,
} from "@/lib/agent/reading-pack";

function bindCompiledSpec(
  compiled: CompileSectionSpecResult | null,
  project: AgentProjectSnapshot,
): BindSectionEvidenceResult | null {
  if (!compiled) return null;
  return bindSectionEvidence({
    spec: compiled.spec,
    referenceEvidence: project.referenceEvidence,
    referenceSourceNames: project.referenceSourceNames,
    references: project.references,
    dataClaims: project.dataClaims,
  });
}

function resolveWriteSpec(
  providedSpec: ReturnType<typeof parseWriteSectionSpec>,
  compiled: CompileSectionSpecResult | null,
  project: AgentProjectSnapshot,
): {
  bind: BindSectionEvidenceResult | null;
  specSource: WriteSpecSource;
  compileSource: CompileSectionSpecResult["source"] | "provided" | "empty";
} {
  if (providedSpec) {
    return {
      bind: bindSectionEvidence({
        spec: providedSpec,
        referenceEvidence: project.referenceEvidence,
        referenceSourceNames: project.referenceSourceNames,
        references: project.references,
        dataClaims: project.dataClaims,
      }),
      specSource: "provided",
      compileSource: "provided",
    };
  }
  if (compiled) {
    return {
      bind: bindCompiledSpec(compiled, project),
      specSource: "compiled",
      compileSource: compiled.source,
    };
  }
  return { bind: null, specSource: "empty", compileSource: "empty" };
}

function extraFromBind(bind: BindSectionEvidenceResult | null, draftText?: string) {
  const extra = bind
    ? evidenceUnboundFinding(bind.unboundCardIds, {
        hadBindablePool: bind.hadBindablePool,
        draftText,
        allowedCiteNs: boundRefNumbers(bind.spec),
      })
    : null;
  return extra ? [extra] : undefined;
}

function softRefsOf(project: AgentProjectSnapshot): { n: number; abstract: string }[] {
  const out: { n: number; abstract: string }[] = [];
  for (const ev of project.referenceEvidence ?? []) {
    if (!isSoftGroundable(ev.abstract) || !ev.abstract) continue;
    out.push({ n: ev.index, abstract: ev.abstract });
  }
  return out;
}

function qaWithBind(
  text: string,
  sectionKey: string,
  bind: BindSectionEvidenceResult | null,
  maxRefIndex?: number,
  dataClaims?: EvidenceClaim[],
  subsectionTitle?: string,
  softRefs?: ReadonlyArray<{ n: number; abstract: string }>,
) {
  return evaluateSectionWritingQa({
    text,
    sectionKey,
    extraFindings: extraFromBind(bind, text),
    maxRefIndex,
    dataClaims,
    spec: bind?.spec ?? null,
    subsectionTitle,
    softRefs,
  });
}

function refCeiling(existing: string[], added?: string[]): number {
  return existing.length + (added?.length ?? 0);
}

async function tryWritingAudit(
  ctx: AgentContext,
  project: AgentProjectSnapshot,
  overlay?: { key: string; text: string },
) {
  if (!ctx.projectId) return undefined;
  try {
    return await auditBoundProjectManuscript({
      userId: ctx.userId,
      projectId: ctx.projectId,
      mode: project.mode,
      outline: project.outline,
      references: project.references,
      referenceEvidence: project.referenceEvidence,
      overlay,
    });
  } catch {
    return undefined;
  }
}

export const writeSectionTool: ToolDefinition = {
  name: "write_section",
  description:
    "调用 Writer 扩写管道为指定章节生成正文（含 RAG）。结果/讨论/摘要/结论（研究型方法）默认写后审查再改；引言/综述默认只出初稿。用户说「审查这一节」或 pipelineMode=full 时低风险节也走全套。"
    + "主路径是 SectionSpec（可传 sectionSpec，或由蓝图/context 编译）。"
    + "context/bullets 只作适配，勿另起炉灶。background / literature_body：蓝图有多个子节时必须带 subsectionTitle 逐节写。"
    + "按本节主张、已绑定编号 [n] 和已有数据一次把正文与引用写齐，不必先精读全库，不要写完停下来问要不要配引用。",
  parameters: {
    type: "object",
    properties: {
      section: {
        type: "string",
        description: "论文章节 key，如 introduction、methods、literature_body",
        enum: [...AGENT_WRITING_SECTIONS],
      },
      sectionSpec: {
        type: "string",
        description:
          "可选 SectionSpecV1 JSON：version=1、sectionKey、claimCards。没有合同时省略。不要传蓝图的 sectionPath/keyPoints",
      },
      context: {
        type: "string",
        description:
          "适配说明或旧要点；有 sectionSpec/蓝图时不必填。有蓝图应对齐该节 purpose/keyPoints",
      },
      bullets: {
        type: "string",
        description:
          "JSON 数组字符串，扩写要点列表（优先于 context）；有蓝图时优先使用该节 keyPoints",
      },
      pipelineMode: {
        type: "string",
        description: "fast（仅 Writer）或 full（Writer+审查+再改）。省略则按章节风险：结果/讨论/摘要/结论走 full，引言/综述走 fast。用户要求审查本节时传 full",
        enum: ["fast", "full"],
      },
      autoFix: {
        type: "string",
        description: "覆盖章节默认：true 强制审查再改，false 只出初稿。省略则跟后台开关+章节表",
      },
      subsectionTitle: {
        type: "string",
        description:
          "子节标题（建议传蓝图 sectionPath 或末级标题）。literature_body 在蓝图有多子节时必填",
      },
      persistToProject: {
        type: "string",
        description: "是否写回项目章节与新增参考文献（默认 true）",
      },
    },
    required: ["section"],
  },
  safety: "write",
  async execute(params, ctx: AgentContext) {
    if (!ctx.projectId) {
      return { success: false, error: "write_section 需要关联 projectId" };
    }

    let sectionRaw = String(params.section ?? "").trim();
    if (!isAgentWritingSectionKey(sectionRaw)) {
      return { success: false, error: `无效章节: ${sectionRaw}` };
    }

    const persistToProject = parsePersistToProject(params.persistToProject);

    const project = await getAgentProjectSnapshot(ctx);
    if (!project) {
      return { success: false, error: "项目不存在或无权访问" };
    }

    const subsectionTitleEarly = params.subsectionTitle
      ? String(params.subsectionTitle).trim()
      : "";
    sectionRaw = coerceBlueprintSectionKey({
      mode: project.mode,
      blueprint: project.globalContext?.blueprint ?? null,
      sectionBodies: project.sectionBodies ?? {},
      sectionKey: sectionRaw,
      subsectionTitle: subsectionTitleEarly,
    });
    if (!isAgentWritingSectionKey(sectionRaw)) {
      return { success: false, error: `无效章节: ${sectionRaw}` };
    }

    if (!isSectionValidForMode(sectionRaw, project.mode)) {
      return {
        success: false,
        error: `章节 ${sectionRaw} 与项目类型 ${project.mode} 不匹配`,
      };
    }

    if (shouldBlockResultsWrite(project.mode, sectionRaw, "empty")) {
      const plot = await loadAgentPlotSources(ctx.userId, ctx.projectId);
      const foundation = assessDataFoundation({
        claimCount: project.dataClaims.length,
        sourceCount: plot?.sources.length ?? 0,
        candidateCount: plot?.candidates.length ?? 0,
      });
      if (shouldBlockResultsWrite(project.mode, sectionRaw, foundation.status)) {
        return { success: false, error: resultsWriteBlockMessage() };
      }
    }

    const multiSubErr = multiSubsectionWriteError(
      sectionRaw,
      subsectionTitleEarly,
      project.globalContext?.blueprint ?? null,
      project.mode,
    );
    if (multiSubErr) {
      return { success: false, error: multiSubErr };
    }

    const orderErr = blueprintOrderSkipError({
      mode: project.mode,
      blueprint: project.globalContext?.blueprint ?? null,
      sectionBodies: project.sectionBodies ?? {},
      sectionKey: sectionRaw,
      subsectionTitle: subsectionTitleEarly,
      userGoal: ctx.goal ?? "",
    });
    if (orderErr) {
      return { success: false, error: orderErr };
    }

    const bulletsParsed = parseWriteBullets(params.bullets);
    if (!bulletsParsed.ok) {
      return { success: false, error: bulletsParsed.error };
    }
    const bullets = bulletsParsed.bullets;

    const context = String(params.context ?? "").trim();
    const providedSpec = parseWriteSectionSpec(params.sectionSpec);
    if (params.sectionSpec != null && String(params.sectionSpec).trim() && !providedSpec) {
      return { success: false, error: describeSectionSpecRejection(params.sectionSpec) };
    }
    const draftContext = resolveWritingDraftContext(context, bullets);

    const pipelineMode = params.pipelineMode === "full" ? "full" : "fast";
    const autoFixRaw = params.autoFix;
    const autoFix =
      autoFixRaw === false || autoFixRaw === "false" || autoFixRaw === "0"
        ? false
        : autoFixRaw === true || autoFixRaw === "true" || autoFixRaw === "1"
          ? true
          : undefined;

    const attemptKey = buildWriteAttemptKey({
      section: sectionRaw,
      context,
      bullets: params.bullets ? String(params.bullets) : undefined,
      pipelineMode,
      autoFix: autoFixRaw as string | boolean | undefined,
      subsectionTitle: params.subsectionTitle
        ? String(params.subsectionTitle)
        : undefined,
    });

    // 断点续写 / 去重：同一次尝试已有足够草稿 → 跳过 AI
    const resume = evaluateWriteResume(ctx.activeWrite, {
      section: sectionRaw,
      context,
      bullets: params.bullets ? String(params.bullets) : undefined,
      pipelineMode,
      autoFix: autoFixRaw as string | boolean | undefined,
      subsectionTitle: params.subsectionTitle
        ? String(params.subsectionTitle)
        : undefined,
    });
    if (resume.action === "reuse") {
      const compiled = providedSpec
        ? null
        : compileSectionSpec({
            sectionKey: sectionRaw,
            subsectionTitle: params.subsectionTitle
              ? String(params.subsectionTitle)
              : undefined,
            context,
            bullets,
            mode: project.mode,
            language: project.language,
            blueprint: project.globalContext?.blueprint ?? null,
            referenceSourceNames: project.referenceSourceNames,
          });
      const { bind } = resolveWriteSpec(providedSpec, compiled, project);
      const maxRefIndex = refCeiling(project.references, resume.references);
      const qa0 = qaWithBind(
        resume.draft,
        sectionRaw,
        bind,
        maxRefIndex,
        project.dataClaims,
        params.subsectionTitle ? String(params.subsectionTitle) : undefined,
        softRefsOf(project),
      );
      const patched = applyWritingPatches(resume.draft, qa0.findings, {
        maxRefIndex,
        sectionKey: sectionRaw,
        allowedCiteNs: boundRefNumbers(bind?.spec),
      });
      const resumeDraft = patched.draft;
      const qaReport = resumeDraft === resume.draft
        ? qa0
        : qaWithBind(
            resumeDraft,
            sectionRaw,
            bind,
            maxRefIndex,
            project.dataClaims,
            params.subsectionTitle ? String(params.subsectionTitle) : undefined,
            softRefsOf(project),
          );
      const blocked = !shouldPersistWritingDraft(qaReport);
      let persisted: { sectionKey: string; referencesAdded: number } | null = null;
      if (persistToProject && !blocked) {
        persisted = await persistAgentDraft(
          ctx.userId,
          ctx.projectId,
          sectionRaw,
          resumeDraft,
          resume.references,
          params.subsectionTitle
            ? { subsectionTitle: String(params.subsectionTitle) }
            : undefined,
        );
      }
      ctx.activeWrite = null;
      await ctx.patchActiveWrite?.(null);
      const writingAudit = await tryWritingAudit(
        ctx,
        project,
        { key: sectionRaw, text: resumeDraft },
      );
      return {
        success: true,
        data: {
          section: sectionRaw,
          draft: resumeDraft,
          charCount: resumeDraft.length,
          newReferences: resume.references,
          pipelineMode: resume.pipelineMode,
          issueCount: 0,
          citationWarnings: 0,
          persisted,
          resumedFrom: resume.resumedFrom,
          qaReport,
          sectionSpec: bind?.spec ?? providedSpec ?? compiled?.spec ?? null,
          specSource: providedSpec ? "provided" : compiled ? "compiled" : "empty",
          writingPatches: patched.patches,
          blocked: blocked || undefined,
          writingAudit,
        },
        summary: appendPatchNoteToSummary(
          appendQaNoteToSummary(resume.summary, qaReport),
          { patches: patched.patches, refined: false },
        ) + (writingAudit ? ` · ${writingAudit.summary}` : ""),
      };
    }

    const { keyError } = getAgentModelConfig("writer");
    if (keyError) {
      return { success: false, error: keyError };
    }

    const subsectionTitleRaw = params.subsectionTitle
      ? String(params.subsectionTitle).trim()
      : "";
    const subsectionTitle = subsectionTitleRaw
      ? manuscriptSubsectionTitle(subsectionTitleRaw)
      : undefined;

    // 嵌套 blueprint + 本节蓝图 hint + assignedSources→检索范围（与工作台扩写对齐）
    const {
      globalContext,
      selectedSourceIds,
    } = prepareAgentWriteBlueprintContext({
      project,
      sectionKey: sectionRaw,
      draftContext: draftContext || context || "（按本节主张扩写）",
      subsectionTitle: subsectionTitleRaw || subsectionTitle,
    });

    const compiled = providedSpec
      ? null
      : compileSectionSpec({
          sectionKey: sectionRaw,
          subsectionTitle,
          context,
          bullets,
          mode: project.mode,
          language: project.language,
          blueprint: globalContext.blueprint ?? null,
          selectedSourceIds,
          referenceSourceNames: project.referenceSourceNames,
        });
    const { bind, specSource, compileSource } = resolveWriteSpec(
      providedSpec,
      compiled,
      project,
    );
    const boundSpec = bind?.spec ?? providedSpec ?? compiled?.spec ?? null;
    if (!boundSpec && !draftContext.trim()) {
      return {
        success: false,
        error: "请提供 sectionSpec、context/bullets，或先生成写作蓝图",
      };
    }
    const specDraft = boundSpec
      ? buildSpecWriterDraft({
          spec: boundSpec,
          context,
          source: specSource === "provided" ? "provided" : compileSource,
        })
      : context || draftContext;
    const bibBlock = formatProjectBibliographyBlock({
      references: project.references,
      evidence: project.referenceEvidence,
      max: 36,
      withAbstract: false,
    });
    const draftForWriter = [specDraft, bibBlock].filter(Boolean).join("\n\n");
    // 蓝图勾选可收窄检索；不要用证据卡绑中的 2～3 个 PDF 锁死 RAG，否则 50 篇综述只会引用前几号
    const ragIds = mergeRagSourceIds(selectedSourceIds, readingPackSourceKeys(ctx));
    const writerEvidence = mergePackWithSlimEvidence(
      project.referenceEvidence,
      boundSpec,
      readingPackIndices(ctx),
      { slice: Boolean(subsectionTitle) },
    );

    const data: WritingInput = {
      title: project.title,
      section: sectionRaw,
      context: draftForWriter,
      bullets: undefined,
      language: project.language,
      template: project.template as WritingInput["template"],
      existingReferences: project.references,
      referenceEvidence: writerEvidence,
      globalContext,
      mode: pipelineMode,
      retrievalMode: "balanced",
      researchDirection: project.researchDirection,
      projectMode: project.mode,
      citationStyle: project.citationStyle,
      subsectionTitle,
      dataClaims: project.dataClaims,
      writerProfile: "slim",
      ...(ragIds?.length ? { selectedSourceIds: ragIds } : {}),
    };

    const progressState = createWriteProgressState();
    const draftAcc = { draft: "", references: [] as string[] };
    const startedAt = Date.now();
    let lastPatchAt = 0;
    let lastStage: string | undefined;

    const toolParams: Record<string, unknown> = {
      section: sectionRaw,
      context,
      ...(params.bullets ? { bullets: String(params.bullets) } : {}),
      pipelineMode,
      ...(autoFixRaw !== undefined ? { autoFix: autoFixRaw } : {}),
      ...(params.subsectionTitle
        ? { subsectionTitle: String(params.subsectionTitle) }
        : {}),
      ...(params.persistToProject !== undefined
        ? { persistToProject: params.persistToProject }
        : {}),
    };

    const buildActive = (
      status: AgentActiveWrite["status"],
      extra?: Partial<AgentActiveWrite>,
    ): AgentActiveWrite => ({
      tool: "write_section",
      attemptKey,
      section: sectionRaw,
      params: toolParams,
      startedAt,
      updatedAt: Date.now(),
      status,
      stage: lastStage,
      draftChars: draftAcc.draft.length,
      draftText: clipActiveWriteDraft(draftAcc.draft),
      pipelineMode,
      references: draftAcc.references,
      ...extra,
    });

    const patchActive = async (status: AgentActiveWrite["status"], force = false) => {
      const now = Date.now();
      if (!force && now - lastPatchAt < ACTIVE_WRITE_PATCH_MIN_MS) return;
      lastPatchAt = now;
      const aw = buildActive(status);
      ctx.activeWrite = aw;
      await ctx.patchActiveWrite?.(aw);
    };

    await patchActive("running", true);

    try {
      const result = await runAgentWriteSection({
        data,
        context: draftForWriter,
        dataClaims: project.dataClaims,
        globalContext,
        userId: ctx.userId,
        signal: ctx.signal,
        autoFix,
        userAskedVerify: userAskedSectionLlmVerify(
          [ctx.goal, ctx.lastTurnTaskText].filter(Boolean).join("\n"),
        ),
        onWritingEvent: (event) => {
          applyWritingEventToDraftAcc(draftAcc, event);
          const progress = translateWritingEventToProgress(sectionRaw, event, progressState);
          if (progress) {
            if (progress.stage) lastStage = progress.stage;
            ctx.emitLiveEvent?.({ type: "agent/progress", ...progress });
          }
          void patchActive("running");
        },
      });

      if (!result.draft) {
        await patchActive("aborted", true);
        return { success: false, error: "Writer 未返回正文" };
      }

      draftAcc.draft = result.draft;
      draftAcc.references = result.references;

      const maxRefIndex = refCeiling(project.references, result.references);
      const repaired = await repairSectionDraft({
        draft: result.draft,
        sectionKey: sectionRaw,
        extraFindingsFor: (text) => extraFromBind(bind, text),
        allowedCiteNs: boundRefNumbers(boundSpec),
        maxRefIndex,
        userId: ctx.userId,
        signal: ctx.signal,
        projectMode: project.mode,
        allowRefine: result.allowPatchRefine,
        dataClaims: project.dataClaims,
        spec: boundSpec,
        subsectionTitle,
        softRefs: softRefsOf(project),
      });

      if (
        subsectionTitle
        && !bodyCoversSubsectionTitle(repaired.draft, subsectionTitle)
      ) {
        const heading = manuscriptSubsectionTitle(subsectionTitle);
        repaired.draft = `### ${heading}\n\n${repaired.draft.trim()}`;
      }

      draftAcc.draft = repaired.draft;
      const qaReport = repaired.qaReport;
      const blocked = !shouldPersistWritingDraft(qaReport);

      let persisted: { sectionKey: string; referencesAdded: number } | undefined;
      if (persistToProject && !blocked) {
        persisted = await persistAgentDraft(
          ctx.userId,
          ctx.projectId,
          sectionRaw,
          repaired.draft,
          result.references,
          subsectionTitle ? { subsectionTitle } : undefined,
        );
      }

      const writingAudit = await tryWritingAudit(
        ctx,
        project,
        { key: sectionRaw, text: repaired.draft },
      );

      const fixNote =
        result.pipelineMode === "full"
          ? result.issueCount > 0
            ? `，自动核查后已按 ${result.issueCount} 条意见修正`
            : "，自动核查通过"
          : "";

      const summary = appendPatchNoteToSummary(
        appendQaNoteToSummary(
          persisted
            ? `已生成并写回 ${sectionRaw}（${repaired.draft.length} 字${fixNote}）`
            : `已生成 ${sectionRaw}（${repaired.draft.length} 字，${result.pipelineMode}${fixNote}）`,
          qaReport,
        ),
        repaired,
      ) + (writingAudit ? ` · ${writingAudit.summary}` : "");

      // 保留 completed 断点：刚写完就断线续跑时可去重，不必再烧 AI
      const completed = buildActive("completed", {
        draftText: clipActiveWriteDraft(repaired.draft),
        draftChars: repaired.draft.length,
        pipelineMode: result.pipelineMode,
        references: result.references,
        completedSummary: summary,
      });
      ctx.activeWrite = completed;
      await ctx.patchActiveWrite?.(completed);

      return {
        success: true,
        data: {
          section: sectionRaw,
          draft: repaired.draft,
          charCount: repaired.draft.length,
          newReferences: result.references,
          pipelineMode: result.pipelineMode,
          verification: result.verification,
          issueCount: result.issueCount,
          citationWarnings: result.citationWarnings,
          persisted: persisted ?? null,
          qaReport,
          sectionSpec: boundSpec,
          specSource,
          writingPatches: repaired.patches,
          writingRefined: repaired.refined || undefined,
          blocked: blocked || undefined,
          writingAudit,
        },
        summary,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // 中断 / 失败：保留已生成草稿供续跑去重
      await patchActive("aborted", true);
      return { success: false, error: message };
    }
  },
};
