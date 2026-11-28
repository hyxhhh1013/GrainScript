import { describe, expect, it } from "vitest";
import {
  cjkPhraseHits,
  extractCjkPhrases,
  paperPriority,
  restrictOrderToTopPapers,
} from "@/lib/rag-rank";
import { collectWritingClaims, writingClaimQueries } from "@/lib/writing-claims";
import type { WritingBlueprint } from "@/contracts/writing-blueprint";
import { rerankChunksForClaims } from "@/lib/rag-claim-rerank";
import {
  extractBestEvidenceSentence,
  judgePassages,
} from "@/lib/rag-passage-judge";
import { formatWritingContextChunkBody } from "@/services/writing-context";
import { diversifyByCategory, pickVectorScanTargets, type RagChunk } from "@/lib/rag";

describe("extractCjkPhrases", () => {
  it("drops section boilerplate and keeps the longest domain phrase", () => {
    const phrases = extractCjkPhrases("研究背景 热解温度决定钾的迁移 生物炭");
    expect(phrases[0]).toBe("热解温度决定钾的迁移");
    expect(phrases).not.toContain("研究背景");
  });
});

describe("paper-first ranking", () => {
  it("keeps the paper whose title contains the phrase over a higher BM25 review", () => {
    const sources = ["review.pdf", "review.pdf", "target.pdf", "other.pdf"];
    const order = restrictOrderToTopPapers({
      order: [0, 1, 2, 3],
      sources,
      scores: [20, 19, 8, 7],
      paperLimit: 1,
      titlePhraseHits: [0, 0, 1, 0],
      bodyPhraseHits: [0, 0, 0, 0],
    });
    expect(order).toEqual([2]);
    expect(cjkPhraseHits("热解温度升高后钾以碳酸盐形式迁移", ["热解温度"])).toBe(1);
  });

  it("gives recent highly cited papers only a small lift", () => {
    const plain = paperPriority(10, {});
    const lifted = paperPriority(10, { year: 2022, citedBy: 120, impactFactor: 8 });
    expect(lifted).toBeGreaterThan(plain);
    expect(lifted / plain).toBeLessThan(1.25);
  });

  it("weights abstract phrase hits above body-only hits and below title hits (PROP-30~32)", () => {
    const bodyOnly = paperPriority(12, { bodyPhraseHits: 1 });
    const withAbstract = paperPriority(10, { abstractPhraseHits: 1 });
    const withTitle = paperPriority(10, { titlePhraseHits: 1 });
    expect(withAbstract).toBeGreaterThan(bodyOnly);
    expect(withTitle).toBeGreaterThan(withAbstract);

    const order = restrictOrderToTopPapers({
      order: [0, 1],
      sources: ["long-review.pdf", "abstract-hit.pdf"],
      scores: [12, 10],
      paperLimit: 1,
      titlePhraseHits: [0, 0],
      abstractPhraseHits: [0, 1],
      bodyPhraseHits: [1, 0],
    });
    expect(order).toEqual([1]);
  });
});

describe("writing claims", () => {
  it("builds one query per claim for the current section", () => {
    const blueprint = {
      sectionGuides: [
        {
          sectionPath: "引言",
          purpose: "交代背景",
          keyPoints: ["生物炭降低土壤有效态镉"],
          claim: "热解温度决定钾的迁移形态",
        },
        {
          sectionPath: "结论",
          purpose: "收束",
          keyPoints: ["不应进入引言检索的另一条长要点"],
        },
      ],
    } as WritingBlueprint;

    const claims = collectWritingClaims(blueprint, "introduction", "review");
    expect(claims[0]).toBe("热解温度决定钾的迁移形态");
    expect(claims.some((c) => c.includes("结论") || c.includes("不应进入"))).toBe(false);

    const queries = writingClaimQueries({
      title: "秸秆热解中钾的迁移",
      researchDirection: "热化学",
      claims,
    });
    expect(queries[0]).toContain("热解温度决定钾的迁移形态");
    expect(queries[0]).toContain("秸秆热解中钾的迁移");
    expect(queries.length).toBeLessThanOrEqual(3);
  });
});

describe("claim rerank and passage judge (PROP-60~63)", () => {
  it("keeps the original order in tests when no judge is injected", async () => {
    const chunks: RagChunk[] = [0, 1, 2, 3].map((i) => ({
      content: `段落${i} 热解温度`,
      metadata: { source: `p${i}.pdf`, category: "热化学", id: String(i) },
    }));
    const out = await rerankChunksForClaims(chunks, ["热解温度决定钾的迁移形态"]);
    expect(out.map((c) => c.metadata.id)).toEqual(["0", "1", "2", "3"]);
  });

  it("extracts the middle evidence sentence matching the claim instead of generic opening text", () => {
    const paragraph = [
      "近年来我国农业废弃物资源化利用受到广泛关注，相关研究不断深入。",
      "本试验采用常规盆栽方法测定了土壤理化性质的动态变化。",
      "当热解温度由 300 ℃ 升高至 600 ℃ 时，生物炭中水溶性钾向碳酸钾形态转化，土壤有效钾含量提升了 42.5%。",
      "上述结果为后续田间试验提供了参考依据。",
    ].join("");
    const picked = extractBestEvidenceSentence(paragraph, ["热解温度决定生物炭中钾的形态转化"]);
    expect(picked).toContain("当热解温度由 300 ℃ 升高至 600 ℃ 时");
    expect(picked).toContain("42.5%");
  });

  it("orders judgePassages stably as support -> neutral -> contradict without deleting contradict (PROP-60)", async () => {
    const res = await judgePassages(
      "生物炭提高了土壤 pH",
      ["p0", "p1", "p2", "p3"],
      async () => [
        { index: 0, verdict: "contradict" },
        { index: 1, verdict: "neutral" },
        { index: 2, verdict: "support" },
        { index: 3, verdict: "support" },
      ],
    );
    expect(res).toEqual([
      { index: 2, verdict: "support" },
      { index: 3, verdict: "support" },
      { index: 1, verdict: "neutral" },
      { index: 0, verdict: "contradict" },
    ]);
  });

  it("does not invoke judge when claims are empty (PROP-63) and tags verdicts when judge is provided (PROP-61)", async () => {
    const chunks: RagChunk[] = [0, 1, 2, 3].map((i) => ({
      content: `前导背景介绍句。第 ${i} 篇指出热解温度对钾迁移有显著影响。`,
      metadata: { source: `p${i}.pdf`, category: "热化学", id: String(i) },
    }));
    let called = 0;
    const emptyOut = await rerankChunksForClaims(chunks, [], {
      judge: async () => {
        called += 1;
        return [];
      },
    });
    expect(called).toBe(0);
    expect(emptyOut).toHaveLength(4);

    const judgedOut = await rerankChunksForClaims(chunks, ["热解温度决定钾的迁移形态"], {
      judge: async () => [
        { index: 0, verdict: "contradict" },
        { index: 2, verdict: "support" },
      ],
    });
    expect(judgedOut.map((c) => c.metadata.id)).toEqual(["2", "1", "3", "0"]);
    expect(judgedOut[0]?.metadata.claimVerdict).toBe("support");
    expect(judgedOut[3]?.metadata.claimVerdict).toBe("contradict");
  });

  it("formats contradict chunks with the fixed warning prefix and highlights mid-paragraph evidence (PROP-62)", () => {
    const contradictChunk: RagChunk = {
      content: "在碱性石灰性土壤中，施用酸性生物炭反而使土壤 pH 下降了 0.3 个单位。",
      metadata: {
        source: "c.pdf",
        category: "热化学",
        id: "c1",
        claimVerdict: "contradict",
      },
    };
    expect(formatWritingContextChunkBody(contradictChunk)).toMatch(
      /^【相反结论，勿写成支持】/,
    );

    const midEvidenceChunk: RagChunk = {
      content:
        "引言背景铺垫文字非常长，讨论了国内外农业发展现状与宏观背景。实验数据表明 500 ℃ 生物炭使水稻增产 18.6%。",
      metadata: {
        source: "s.pdf",
        category: "热化学",
        id: "s1",
        claimVerdict: "support",
        evidenceSentence: "实验数据表明 500 ℃ 生物炭使水稻增产 18.6%。",
      },
    };
    expect(formatWritingContextChunkBody(midEvidenceChunk)).toContain(
      "【核心证据句】实验数据表明 500 ℃ 生物炭使水稻增产 18.6%。",
    );
  });
});

describe("diversifyByCategory", () => {
  it("picks the highest-ranked chunk from another category instead of an arbitrary pool item", () => {
    const c1: RagChunk = { content: "a1", metadata: { source: "a1.pdf", category: "热化学", id: "1" } };
    const c2: RagChunk = { content: "a2", metadata: { source: "a2.pdf", category: "热化学", id: "2" } };
    const c3: RagChunk = { content: "a3", metadata: { source: "a3.pdf", category: "热化学", id: "3" } };
    const bestOther: RagChunk = { content: "b-high", metadata: { source: "b1.pdf", category: "土壤学", id: "4" } };
    const lowOther: RagChunk = { content: "b-low", metadata: { source: "b2.pdf", category: "土壤学", id: "5" } };

    const out = diversifyByCategory([c1, c2, c3], [c1, c2, c3, bestOther, lowOther]);
    expect(out.map((c) => c.metadata.id)).toEqual(["1", "2", "4"]);
  });

  it("keeps topChunks unchanged when rankedCandidates has no other category", () => {
    const chunks: RagChunk[] = ["1", "2", "3"].map((id) => ({
      content: `a${id}`,
      metadata: { source: `a${id}.pdf`, category: "热化学", id },
    }));
    expect(diversifyByCategory(chunks, chunks)).toEqual(chunks);
  });
});

describe("pickVectorScanTargets", () => {
  it("scans the full pool independently when poolSize <= fullScanLimit (even with BM25 hits)", () => {
    const bm25 = Array.from({ length: 1000 }, (_, i) => (i < 500 ? 5 : 0));
    const targets = pickVectorScanTargets(1000, bm25, 10, 50_000);
    expect(targets).toHaveLength(1000);
    expect(targets).toContain(999);
  });

  it("caps scan at fullScanLimit while keeping BM25 tops + stratified coverage for huge pools", () => {
    const bm25 = Array.from({ length: 2000 }, (_, i) => (i === 1999 ? 10 : 0));
    const targets = pickVectorScanTargets(2000, bm25, 10, 100);
    expect(targets.length).toBeLessThanOrEqual(100);
    expect(targets).toContain(1999);
    expect(targets.some((i) => i < 100)).toBe(true);
  });
});
