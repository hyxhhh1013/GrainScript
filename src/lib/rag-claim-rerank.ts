import type { RagChunk } from "@/lib/rag";
import { cleanSourceName } from "@/lib/rag";
import {
  extractBestEvidenceSentence,
  judgePassages,
  type PassageJudgeFn,
} from "@/lib/rag-passage-judge";

const RERANK_CAP = 12;

export interface RerankChunksOptions {
  /** 单测可注入假 judge，不发起真实网络请求 */
  judge?: PassageJudgeFn;
}

/**
 * PROP-61/63：写作检索在已有主张时，先从 Top 12 段提取最匹配主张的核心证据句（<2ms 本地分句），
 * 再用单次 judgePassages 调用完成 support / neutral / contradict 排序与标记（替代旧纯编号重排）。
 * 无主张（claims 为空）、失败、超时或测试环境（未注入 judge 时）保持词面顺序。
 */
export async function rerankChunksForClaims(
  chunks: RagChunk[],
  claims: string[],
  opts?: RerankChunksOptions,
): Promise<RagChunk[]> {
  const usable = claims.map((c) => c.trim()).filter((c) => c.length >= 8);
  if (usable.length === 0 || chunks.length === 0) return chunks;

  const top = chunks.slice(0, RERANK_CAP).map((chunk) => {
    const evidenceSentence = extractBestEvidenceSentence(chunk.content, usable);
    return {
      ...chunk,
      metadata: {
        ...chunk.metadata,
        ...(evidenceSentence ? { evidenceSentence } : {}),
      },
    };
  });
  const rest = chunks.slice(RERANK_CAP);

  const shouldCallJudge =
    Boolean(opts?.judge)
    || (!process.env.VITEST && process.env.RAG_CLAIM_RERANK !== "0" && chunks.length >= 4);

  if (!shouldCallJudge) {
    return [...top, ...rest];
  }

  const passages = top.map((chunk) => {
    const name = cleanSourceName(chunk.metadata.source);
    const excerpt =
      chunk.metadata.evidenceSentence
      || (chunk.content || "").replace(/\s+/g, " ").slice(0, 180);
    return `${name} ${excerpt}`;
  });

  try {
    const verdicts = await judgePassages(usable.join("\n"), passages, opts?.judge);
    if (verdicts.length === 0) return [...top, ...rest];
    const ordered: RagChunk[] = verdicts.map(({ index, verdict }) => {
      const target = top[index]!;
      return {
        ...target,
        metadata: {
          ...target.metadata,
          claimVerdict: verdict,
        },
      };
    });
    return [...ordered, ...rest];
  } catch {
    return [...top, ...rest];
  }
}
