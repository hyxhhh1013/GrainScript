import type { EvidenceClaim } from "@/contracts/data-source";
import {
  compactCitationsToUsedReferences,
  remapBracketCitations,
  resolveAllowedCitationIndices,
  stripDisallowedCitations,
  stripEmbeddedBibliography,
} from "@/lib/reference-reorder";
import {
  CITATION_GROUP_RE,
  expandCitationGroup,
  normalizeAllCitationFormats,
  validateCitations,
  validateDataClaims,
} from "@/lib/citation";
import type { PreparedWritingContext, WritingPipelineEmit } from "../types";

/**
 * 保留项目既有参考文献的 1..existingCount 全局编号不变，
 * 仅对本节新增且被正文引用的 newSources 做顺延紧凑映射（existingCount + 1..）。
 */
function preserveGlobalAndCompactNewCitations(
  text: string,
  referencesByIndex: string[],
  existingCount: number,
): { text: string; references: string[]; refMapping: Record<string, number> } {
  const usedOrder: number[] = [];
  const usedSet = new Set<number>();
  const re = new RegExp(CITATION_GROUP_RE.source, CITATION_GROUP_RE.flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    for (const n of expandCitationGroup(m[1])) {
      if (n >= 1 && n <= referencesByIndex.length && !usedSet.has(n)) {
        usedSet.add(n);
        usedOrder.push(n);
      }
    }
  }

  // 既有文献 [1..existingCount] 原位保留；新增文献 (> existingCount) 只保留被引用到的并按首次出现顺延
  const indexMap: Record<number, number> = {};
  for (let i = 1; i <= existingCount; i++) {
    indexMap[i] = i;
  }
  const keptNewSources: string[] = [];
  let nextNewIndex = existingCount + 1;
  for (const oldIdx of usedOrder) {
    if (oldIdx > existingCount) {
      const src = referencesByIndex[oldIdx - 1];
      if (src) {
        indexMap[oldIdx] = nextNewIndex;
        keptNewSources.push(src);
        nextNewIndex++;
      }
    }
  }

  const remappedText = remapBracketCitations(normalizeAllCitationFormats(text), indexMap);

  const finalRefs = [
    ...referencesByIndex.slice(0, existingCount),
    ...keptNewSources,
  ];
  const refMapping: Record<string, number> = {};
  finalRefs.forEach((src, i) => {
    if (src) refMapping[src] = i + 1;
  });

  return { text: remappedText, references: finalRefs, refMapping };
}

/** 快速/逐条路径：归一化 + 仅保留有 RAG 全文的编号 */
export function sanitizeDraftCitations(
  draft: string,
  prepared: PreparedWritingContext,
): string {
  const allowed = resolveAllowedCitationIndices(
    prepared.referencesByIndex.length,
    prepared.groundedRefIndices,
  );
  const normalized = stripEmbeddedBibliography(normalizeAllCitationFormats(draft));
  return stripDisallowedCitations(normalized, allowed);
}

export interface FinalizeCitationsResult {
  text: string;
  references: string[];
  usedNewSources: string[];
  /** 是否相对输入草稿改写了正文（含 sanitize / 紧凑重排） */
  textChanged: boolean;
}

/**
 * 定稿引用：sanitize → 按首次出现紧凑重排 [n] 与参考文献表 → 发 SSE。
 * 保证正文编号与 references 列表 1..K 对齐。
 */
export function finalizeAndEmitCitations(
  draft: string,
  prepared: PreparedWritingContext,
  emit: WritingPipelineEmit,
): FinalizeCitationsResult {
  const sanitized = sanitizeDraftCitations(draft, prepared);
  const existingCount = prepared.existingReferenceCount ?? 0;

  let text = sanitized;
  let references: string[] = [];
  let refMapping = prepared.refMapping;

  if (existingCount > 0) {
    // 项目已有全局参考文献池 [1..M]：必须保留全局编号不变，仅对本节新增且被引用的来源顺延编号，
    // 防止单节写作把 [7],[4],[8] 改写成 [1],[2],[3] 导致写回项目后与 project.references 错位。
    const preserved = preserveGlobalAndCompactNewCitations(
      sanitized,
      prepared.referencesByIndex,
      existingCount,
    );
    text = preserved.text;
    references = preserved.references;
    refMapping = preserved.refMapping;
  } else {
    const compacted = compactCitationsToUsedReferences(sanitized, prepared.referencesByIndex);
    if (compacted && compacted.references.length > 0) {
      text = compacted.text;
      references = compacted.references;
      refMapping = {};
      compacted.references.forEach((src, i) => {
        refMapping[src] = i + 1;
      });
    }
  }

  if (text !== draft) {
    emit({ type: "corrected_text", text });
  }

  const usedNewSources = references.filter((ref) => prepared.newSources.includes(ref));

  if (references.length > 0) {
    emit({ type: "references", references, refMapping });
  } else if (Object.keys(prepared.refMapping).length > 0) {
    emit({ type: "info", info: "", refMapping: prepared.refMapping });
  }

  return {
    text,
    references,
    usedNewSources,
    textChanged: text !== draft,
  };
}

/** @deprecated 使用 finalizeAndEmitCitations；保留供旧调用兼容 */
export function emitDraftReferences(
  draft: string,
  prepared: PreparedWritingContext,
  emit: WritingPipelineEmit,
): string[] {
  return finalizeAndEmitCitations(draft, prepared, emit).usedNewSources;
}

export async function runFinalizePhase(
  refinedDraft: string,
  correctedDraft: string,
  prepared: PreparedWritingContext,
  dataClaims: EvidenceClaim[],
  emit: WritingPipelineEmit,
): Promise<void> {
  const { contextText } = prepared;

  emit({
    type: "pipeline_step",
    step: "checking_citations",
    status: "running",
    detail: "正在校验引用真实性...",
  });

  const checkTarget = refinedDraft || correctedDraft;
  const finalized = finalizeAndEmitCitations(checkTarget, prepared, emit);

  const citationChecks = validateCitations(finalized.text, contextText);
  const failedChecks = citationChecks.filter((c) => !c.passed);
  if (failedChecks.length > 0) {
    emit({
      type: "citation_warnings",
      warnings: failedChecks.map((c) => ({
        num: c.number,
        overlap: Math.round(c.overlap * 100),
        context:
          c.citedSentence.length > 120 ? c.citedSentence.slice(0, 120) + "..." : c.citedSentence,
      })),
    });
  }

  if (dataClaims.length > 0) {
    const dataChecks = validateDataClaims(finalized.text, dataClaims);
    const failedDataChecks = dataChecks.filter((c) => !c.found || !c.citedCorrectly);
    if (failedDataChecks.length > 0) {
      emit({ type: "data_claim_warnings", warnings: failedDataChecks });
      emit({
        type: "pipeline_step",
        step: "checking_data",
        status: "done",
        detail: `${failedDataChecks.length} 条数据证据异常`,
      });
    } else {
      emit({
        type: "pipeline_step",
        step: "checking_data",
        status: "done",
        detail: "数据证据核查通过",
      });
    }
  }

  const citFailedCount = failedChecks.length;
  const newRefCount = finalized.usedNewSources.length;
  emit({
    type: "pipeline_step",
    step: "checking_citations",
    status: "done",
    detail: `${citFailedCount > 0 ? `发现 ${citFailedCount} 条引用风险` : "引用校验通过"}${newRefCount > 0 ? `，已追加 ${newRefCount} 条参考文献` : ""}`,
  });

  emit({ type: "status", status: "completed" });
}
