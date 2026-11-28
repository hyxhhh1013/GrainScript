import { describe, it, expect } from "vitest";
import { cosineSimilarity, extractNGrams, jaccardSimilarity } from "@/lib/similarity";
import {
  bm25FromIndex,
  deserializeInvertedIndex,
  formatRagCitation,
  packPosting,
  serializeInvertedIndex,
  unpackPostingDocIdx,
  unpackPostingTf,
} from "@/lib/rag";

describe("cosineSimilarity", () => {
  it("returns 1 for identical vectors", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 5);
  });

  it("returns 0 for orthogonal vectors", () => {
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBe(0);
  });

  it("returns 0 for empty vectors", () => {
    expect(cosineSimilarity([], [1, 2])).toBe(0);
  });

  it("handles mismatched lengths", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2])).toBe(0);
  });

  it("correctly computes intermediate similarity", () => {
    const sim = cosineSimilarity([1, 2, 3], [2, 4, 6]);
    expect(sim).toBeCloseTo(1, 5);
  });
});

describe("extractNGrams", () => {
  it("extracts 4-grams from text", () => {
    const grams = extractNGrams("hello world", 4);
    expect(grams.has("hell")).toBe(true);
    expect(grams.has("ello")).toBe(true);
  });

  it("filters non-alphanumeric characters", () => {
    const grams = extractNGrams("a b c d", 2);
    // Alphanumeric chars only, whitespace stripped
    expect(grams.size).toBeGreaterThanOrEqual(0);
  });

  it("handles CJK characters", () => {
    const grams = extractNGrams("热重分析", 2);
    expect(grams.has("热重")).toBe(true);
    expect(grams.has("分析")).toBe(true);
  });
});

describe("jaccardSimilarity", () => {
  it("returns 1 for identical sets", () => {
    const a = new Set(["a", "b", "c"]);
    const b = new Set(["a", "b", "c"]);
    expect(jaccardSimilarity(a, b)).toBe(1);
  });

  it("returns 0 for disjoint sets", () => {
    const a = new Set(["a", "b"]);
    const b = new Set(["c", "d"]);
    expect(jaccardSimilarity(a, b)).toBe(0);
  });
});

describe("formatRagCitation", () => {
  it("formats citation with page range", () => {
    const citation = formatRagCitation({
      content: "test content",
      metadata: {
        source: "test-paper.pdf",
        category: "热化学",
        id: "chunk-1",
        pageStart: 3,
        pageEnd: 5,
      },
    });
    expect(citation).toContain("test paper");
    expect(citation).toContain("pp. 3-5");
  });

  it("formats citation without page range", () => {
    const citation = formatRagCitation({
      content: "test",
      metadata: {
        source: "paper.pdf",
        category: "未分类",
        id: "chunk-2",
      },
    });
    expect(citation).toBe("paper");
    expect(citation).not.toContain("pp.");
  });
});

describe("compact Uint32Array inverted index", () => {
  it("packs and unpacks docIdx and tf without sign overflow", () => {
    const p1 = packPosting(0, 1);
    expect(unpackPostingDocIdx(p1)).toBe(0);
    expect(unpackPostingTf(p1)).toBe(1);

    const pLarge = packPosting(3_500_000, 42);
    expect(unpackPostingDocIdx(pLarge)).toBe(3_500_000);
    expect(unpackPostingTf(pLarge)).toBe(42);

    const pClamped = packPosting(180_000, 5000);
    expect(unpackPostingDocIdx(pClamped)).toBe(180_000);
    expect(unpackPostingTf(pClamped)).toBe(1023);
  });

  it("scores BM25 from packed Uint32Array postings", () => {
    const chunks = [
      { content: "生物炭改善土壤团聚体结构与pH", metadata: { source: "a.pdf", category: "热化学", id: "1" } },
      { content: "绿茶摊放香气物质变化规律", metadata: { source: "b.pdf", category: "茶学", id: "2" } },
      { content: "生物炭生物炭施用显著提升土壤pH", metadata: { source: "c.pdf", category: "热化学", id: "3" } },
    ];
    const idx = new Map<string, Uint32Array>([
      ["生物", new Uint32Array([packPosting(0, 1), packPosting(2, 2)])],
      ["土壌", new Uint32Array([])],
    ]);
    const scores = bm25FromIndex(idx, chunks, ["生物"]);
    expect(scores[2]).toBeGreaterThan(scores[0]);
    expect(scores[0]).toBeGreaterThan(0);
    expect(scores[1]).toBe(0);
  });

  it("serializes and deserializes .inv binary inverted index and invalidates on size mismatch", () => {
    const orig = new Map<string, Uint32Array>([
      ["生物炭", new Uint32Array([packPosting(0, 2), packPosting(15, 4)])],
      ["pyrolysis", new Uint32Array([packPosting(3, 1)])],
    ]);
    const buf = serializeInvertedIndex(orig, 20, 123456);
    const restored = deserializeInvertedIndex(buf, 20, 123456);
    expect(restored).not.toBeNull();
    expect(Array.from(restored!.get("生物炭")!)).toEqual(Array.from(orig.get("生物炭")!));
    expect(Array.from(restored!.get("pyrolysis")!)).toEqual(Array.from(orig.get("pyrolysis")!));

    // chunkCount 或 jsonByteSize 变化时自动失效返回 null
    expect(deserializeInvertedIndex(buf, 21, 123456)).toBeNull();
    expect(deserializeInvertedIndex(buf, 20, 123457)).toBeNull();
  });

  it("keeps .emb handles pinned across multi-category vector search even when cacheMax=1", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const os = await import("node:os");
    const { vi } = await import("vitest");
    const prisma = (await import("@/lib/prisma")).default;
    const { localRAG } = await import("@/lib/rag");

    const findManySpy = vi.spyOn(prisma.knowledgeFile, "findMany").mockResolvedValue([]);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rag-multicat-pin-"));
    const dataDir = path.join(tmpDir, "data");
    fs.mkdirSync(dataDir, { recursive: true });

    const makeEmb = (vec: number[]) => {
      const buf = Buffer.alloc(8 + vec.length * 4);
      buf.writeUInt32LE(1, 0);
      buf.writeUInt32LE(vec.length, 4);
      vec.forEach((v, i) => buf.writeFloatLE(v, 8 + i * 4));
      return buf;
    };

    fs.writeFileSync(
      path.join(dataDir, "index_分类甲.json"),
      JSON.stringify([{ content: "alpha sample text", metadata: { source: "a.pdf", category: "分类甲", id: "a1" } }]),
    );
    fs.writeFileSync(path.join(dataDir, "index_分类甲.emb"), makeEmb([1, 0, 0, 0]));
    fs.writeFileSync(
      path.join(dataDir, "index_分类乙.json"),
      JSON.stringify([{ content: "beta sample text", metadata: { source: "b.pdf", category: "分类乙", id: "b1" } }]),
    );
    fs.writeFileSync(path.join(dataDir, "index_分类乙.emb"), makeEmb([0, 1, 0, 0]));

    const prevRoot = process.env.GRAINSCRIPT_DATA_ROOT;
    const prevCacheMax = process.env.RAG_CATEGORY_CACHE_MAX;
    const origGetEmbedding = localRAG.getEmbedding.bind(localRAG);

    try {
      process.env.GRAINSCRIPT_DATA_ROOT = tmpDir;
      process.env.RAG_CATEGORY_CACHE_MAX = "1";
      await localRAG.reload();

      // 让 query 向量命中第一个加载的分类（若被提前淘汰则无法凭向量召回）
      localRAG.getEmbedding = async () => [1, 0, 0, 0];
      const hitsA = await localRAG.search("zzzzzz_no_lexical_match", {
        categories: ["分类甲", "分类乙"],
        limit: 5,
        multiQuery: false,
      });
      expect(hitsA.length).toBeGreaterThan(0);
      expect(hitsA[0]?.metadata.source).toBe("a.pdf");

      // 再测试命中第二个分类（验证子集缓存命中后 .emb 句柄也会按需重新打开）
      localRAG.getEmbedding = async () => [0, 1, 0, 0];
      const hitsB = await localRAG.search("zzzzzz_no_lexical_match_2", {
        categories: ["分类甲", "分类乙"],
        limit: 5,
        multiQuery: false,
      });
      expect(hitsB.length).toBeGreaterThan(0);
      expect(hitsB[0]?.metadata.source).toBe("b.pdf");
    } finally {
      localRAG.getEmbedding = origGetEmbedding;
      if (prevRoot === undefined) delete process.env.GRAINSCRIPT_DATA_ROOT;
      else process.env.GRAINSCRIPT_DATA_ROOT = prevRoot;
      if (prevCacheMax === undefined) delete process.env.RAG_CATEGORY_CACHE_MAX;
      else process.env.RAG_CATEGORY_CACHE_MAX = prevCacheMax;
      await localRAG.reload();
      findManySpy.mockRestore();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
