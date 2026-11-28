import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { fetchWithRetry } from "@/lib/fetch-with-retry";
import {
  ensureBibMapLoaded,
  getCachedBibMap,
  invalidateKnowledgeBibCache,
  listKnowledgeCategories,
} from "@/lib/knowledge-metadata";
import {
  EXTERNAL_ABSTRACT_CATEGORY,
  resolveRagCategoryName,
} from "@/lib/knowledge-category-hints";
import { parseLabPdfFilename } from "@/lib/lab-pdf-filename";
import { resolveProjectRuntimePath } from "@/lib/runtime-paths";
import { cosineSimilarity } from "./similarity";
import { buildRagSearchTerms, buildRagSearchTermWeights, expandRagQueries, inferCategoriesFromQuery, collectIndexTermTf, shouldUseMultiQuery } from "@/lib/rag-query-expand";
import { categoriesMentionedInText, unionSearchCategories } from "@/lib/knowledge-category-hints";
import {
  referencesScoreMultiplier,
  externalAbstractScoreMultiplier,
  ragListRrfWeight,
} from "@/lib/rag-chunk-quality";
import { createLogger } from "@/lib/logger";
import {
  cjkPhraseHits,
  extractCjkPhrases,
  restrictOrderToTopPapers,
} from "@/lib/rag-rank";

const log = createLogger("rag");

/** 单条索引块（与 data/index.json 一致，metadata 可扩展） */
export interface RagChunk {
  content: string;
  embedding?: number[];
  metadata: {
    source: string;
    category: string;
    id: string;
    documentType?: string;
    pageStart?: number;
    pageEnd?: number;
    chunkIndex?: number;
    /**
     * 外部摘要 chunk 物理落在「外部摘要」索引，但 UI/范围检索归属此实验室分类。
     * 有此字段时，按 preferredCategory 参与烟草/茶学等 scoped 检索。
     */
    preferredCategory?: string;
    /**
     * 文献 PDF 的 IMRaD 章节（introduction/methods/results…）。
     * 旧索引可能没有此字段；写作检索按节取证时未标注块仍可用。
     */
    section?: string;
    /**
     * 写作检索出口针对本节主张的支撑判定（PROP-60~62：support / contradict / neutral）。
     */
    claimVerdict?: "support" | "contradict" | "neutral";
    /**
     * 从千字 chunk 中动态抽取的最匹配主张的核心证据原句（<2ms 本地分句提纯）。
     */
    evidenceSentence?: string;
  };
}

export interface BibEntry {
  name: string;
  path?: string;
  category: string;
  chunkCount: number;
  documentType?: string;
  gbTag?: string;
  bib?: {
    title?: string;
    abstract?: string;
    authors?: string[];
    firstAuthor?: string;
    year?: number;
    journal?: string;
    volume?: string;
    issue?: string;
    pages?: string;
    doi?: string;
    patentNumber?: string;
    inventors?: string[];
    applicant?: string;
    publicationDate?: string;
    isbn?: string;
    publisher?: string;
  } | null;
  /** 篇级排序用，来自 KnowledgeFile.metrics，不是正文 */
  citedByCount?: number;
  impactFactor?: number;
}

// ── 二进制 Embedding 存储 ─────────────────────────────────────────────────

const EMB_HEADER_SIZE = 8; // version: uint32 + dim: uint32

/**
 * 从 .emb 二进制文件按需读取 embedding。
 * 文件格式（小端序）：
 *   [0..3]   version: uint32 = 1
 *   [4..7]   dim: uint32
 *   [8..]    float32[] — 按 chunk 索引顺序平铺
 */
class EmbeddingStore {
  // 不再把整个 .emb 常驻内存；只保留同步 fd + 维度信息，按需 pread 单条向量（避免 Node 22+ FileHandle GC 崩溃与并发竞态）。
  private meta = new Map<string, { fd: number; dim: number; count: number }>();

  /** 检查指定分类是否有 .emb 文件 */
  has(category: string): boolean {
    const p = this.embPath(category);
    return fs.existsSync(p);
  }

  /** 打开 .emb 文件描述符并读取头部（不读全文，内存恒定，同步原子无竞态） */
  async load(category: string): Promise<{ dim: number; count: number }> {
    const cached = this.meta.get(category);
    if (cached) return { dim: cached.dim, count: cached.count };

    const p = this.embPath(category);
    if (!fs.existsSync(p)) return { dim: 0, count: 0 };

    let fd: number | null = null;
    try {
      fd = fs.openSync(p, "r");
      const header = Buffer.alloc(EMB_HEADER_SIZE);
      fs.readSync(fd, header, 0, EMB_HEADER_SIZE, 0);
      const version = header.readUInt32LE(0);
      const dim = header.readUInt32LE(4);
      if (version !== 1 || dim <= 0) {
        log.error("embedding file unknown version/dim", { path: p, version, dim });
        fs.closeSync(fd);
        return { dim: 0, count: 0 };
      }
      const { size } = fs.fstatSync(fd);
      const count = Math.floor((size - EMB_HEADER_SIZE) / (dim * 4));
      this.meta.set(category, { fd, dim, count });
      return { dim, count };
    } catch (e) {
      log.fail("embedding file open failed", e, { path: p });
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {
          /* ignore */
        }
      }
      return { dim: 0, count: 0 };
    }
  }

  /** 按需从磁盘 pread 单条向量（同步读，单次仅 dim×4 字节） */
  get(category: string, index: number): number[] | null {
    const m = this.meta.get(category);
    if (!m || index < 0 || index >= m.count) return null;

    const byteLen = m.dim * 4;
    const buf = Buffer.allocUnsafe(byteLen);
    const offset = EMB_HEADER_SIZE + index * byteLen;
    try {
      fs.readSync(m.fd, buf, 0, byteLen, offset);
    } catch (e) {
      log.fail("embedding pread failed", e, { category, index });
      return null;
    }
    const arr = new Array<number>(m.dim);
    for (let i = 0; i < m.dim; i++) arr[i] = buf.readFloatLE(i * 4);
    return arr;
  }

  /** 关闭并卸载指定分类的文件描述符 */
  unload(category: string): void {
    const m = this.meta.get(category);
    if (m) {
      this.meta.delete(category);
      try {
        fs.closeSync(m.fd);
      } catch {
        /* ignore */
      }
    }
  }

  clear(): void {
    for (const m of this.meta.values()) {
      try {
        fs.closeSync(m.fd);
      } catch {
        /* ignore */
      }
    }
    this.meta.clear();
  }

  private embPath(category: string): string {
    const cat = resolveRagCategoryName(category) ?? category;
    return resolveProjectRuntimePath("data", `index_${cat}.emb`);
  }

  /** 读取任一 index_*.emb 的文件头维度（用于 query 向量一致性校验）；无 .emb 或读失败返回 0 */
  anyDim(): number {
    const dir = resolveProjectRuntimePath("data");
    let embFile: string | null = null;
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.startsWith("index_") && f.endsWith(".emb")) {
          embFile = path.join(dir, f);
          break;
        }
      }
    } catch {
      return 0;
    }
    if (!embFile) return 0;
    try {
      const fd = fs.openSync(embFile, "r");
      try {
        const header = Buffer.alloc(EMB_HEADER_SIZE);
        fs.readSync(fd, header, 0, EMB_HEADER_SIZE, 0);
        const version = header.readUInt32LE(0);
        const dim = header.readUInt32LE(4);
        return version === 1 && dim > 0 ? dim : 0;
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return 0;
    }
  }
}

// ── 书目元数据（Prisma KnowledgeFile，见 knowledge-metadata.ts）────────────

export function resolveBibEntry(source: string): BibEntry | undefined {
  const map = getCachedBibMap();
  const direct = map.get(source);
  if (direct) return direct;
  const base = path.basename(source.replace(/\\/g, "/"));
  const byBase = map.get(base);
  if (byBase) return byBase;
  if (!source.endsWith(".pdf")) {
    const withPdf = map.get(source + ".pdf");
    if (withPdf) return withPdf;
    const baseWithPdf = map.get(base + ".pdf");
    if (baseWithPdf) return baseWithPdf;
  }
  return undefined;
}

/** @deprecated 优先使用 ensureBibMapLoaded；同步读缓存，未加载时为空 Map */
export function getBibMap(): Map<string, BibEntry> {
  return getCachedBibMap();
}

export function invalidateBibCache(): void {
  invalidateKnowledgeBibCache();
}

export { ensureBibMapLoaded };

// ── 检索算法常量 ───────────────────────────────────────────────────────────

const RRF_K = 60;
const BM25_K1 = 1.2;
const BM25_B = 0.75;
const DEFAULT_MAX_PER_SOURCE = 4;
const EMB_QUERY_CACHE_MAX = 256;
const SUBSET_CACHE_MAX = 1;

/** 预热模式：light=仅元数据（默认）；full=全库灌入；0/off=关闭 */
function ragWarmupMode(): "light" | "full" | "off" {
  const raw = (process.env.RAG_WARMUP ?? "light").trim().toLowerCase();
  if (raw === "0" || raw === "off" || raw === "false" || raw === "no") return "off";
  if (raw === "full" || raw === "1" || raw === "true" || raw === "yes") return "full";
  return "light";
}

/** 全库/多分类检索时是否逐分类加载并释放（省内存；默认开） */
function ragStreamCategories(): boolean {
  return process.env.RAG_STREAM_CATEGORIES !== "0";
}

/** 常驻分类缓存上限；0=不限制。流式检索时默认只保留 1 个最近使用分类 */
function ragCategoryCacheMax(): number {
  const defaultMax = ragStreamCategories() ? "1" : "2";
  const n = Number(process.env.RAG_CATEGORY_CACHE_MAX ?? defaultMax);
  if (!Number.isFinite(n) || n < 0) return 1;
  return Math.floor(n);
}

/** 多路检索结果 RRF 融合（按 chunk id 去重；纯外部摘要列表降权） */
export function rrfMergeChunkLists(lists: RagChunk[][], k = 60): RagChunk[] {
  const scores = new Map<string, { chunk: RagChunk; score: number }>();
  for (const list of lists) {
    const listW = ragListRrfWeight(list);
    list.forEach((chunk, rank) => {
      const id =
        chunk.metadata.id ||
        `${chunk.metadata.source}:${chunk.metadata.chunkIndex ?? 0}:${chunk.metadata.pageStart ?? 0}`;
      const add = listW / (k + rank + 1);
      const prev = scores.get(id);
      if (prev) prev.score += add;
      else scores.set(id, { chunk, score: add });
    });
  }
  return Array.from(scores.values())
    .sort((a, b) => b.score - a.score)
    .map((x) => x.chunk);
}

function getEmbeddingsUrl(): string {
  const full = process.env.RAG_EMBEDDINGS_URL?.trim();
  if (full) return full;
  const base = (process.env.RAG_EMBEDDING_API_BASE || "").trim();
  if (base) return `${base.replace(/\/$/, "")}/embeddings`;
  return "";
}

function getEmbeddingModel(): string {
  return process.env.RAG_EMBEDDING_MODEL?.trim() || "";
}

function getEmbeddingApiKey(): string | undefined {
  return process.env.RAG_EMBEDDING_API_KEY?.trim()
    || (process.env.RAG_EMBEDDINGS_URL?.trim() ? process.env.DEEPSEEK_API_KEY?.trim() : undefined)
    || (process.env.RAG_EMBEDDING_API_BASE?.trim() ? process.env.DEEPSEEK_API_KEY?.trim() : undefined)
    || undefined;
}

// ── 分词（BM25 词项；含同义词扩展见 rag-query-expand.ts） ─────────────────

const DEFAULT_VECTOR_FULL_SCAN_LIMIT = 50_000;
const DEFAULT_EMBED_MAX_CHARS = 1500;

function getVectorFullScanLimit(): number {
  const raw = process.env.RAG_VECTOR_FULL_SCAN_LIMIT;
  if (raw !== undefined && raw.trim() !== "") {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return DEFAULT_VECTOR_FULL_SCAN_LIMIT;
}

function getEmbeddingMaxChars(): number {
  const raw = process.env.RAG_EMBED_MAX_CHARS;
  if (raw !== undefined && raw.trim() !== "") {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n >= 128) return n;
  }
  return DEFAULT_EMBED_MAX_CHARS;
}

/**
 * 选取需要计算余弦相似度的块索引：
 * - 当语料池规模 <= fullScanLimit（默认 50,000）时全量扫描，使向量真正独立参与双路召回，
 *   不再受限于 BM25 词面命中（解决跨语种/纯语义召回被 BM25 截断的问题）。
 * - 超出上限的超大语料池时，保留 BM25 Top 候选 + 对全库均匀分层抽样补足至上限。
 */
export function pickVectorScanTargets(
  poolSize: number,
  bm25: number[],
  limit: number,
  fullScanLimit = getVectorFullScanLimit(),
): number[] {
  if (poolSize <= 0) return [];
  if (poolSize <= fullScanLimit) {
    return Array.from({ length: poolSize }, (_, i) => i);
  }

  const picked = new Set<number>();
  const bm25Cap = Math.min(Math.max(limit * 40, 400), Math.floor(fullScanLimit / 2));
  for (const i of argsortDescending(bm25)) {
    if (bm25[i] <= 0) break;
    picked.add(i);
    if (picked.size >= bm25Cap) break;
  }

  const remaining = fullScanLimit - picked.size;
  if (remaining > 0) {
    const step = poolSize / remaining;
    for (let k = 0; k < remaining; k++) {
      picked.add(Math.min(poolSize - 1, Math.floor(k * step)));
    }
  }
  return [...picked];
}

// ── 倒排索引（紧凑 Uint32Array 打包：高 22 位 chunkIdx，低 10 位 tf）──────

const POSTING_TF_BITS = 10;
const POSTING_TF_MAX = (1 << POSTING_TF_BITS) - 1; // 1023
const POSTING_TF_MASK = POSTING_TF_MAX;

/**
 * 将 (chunkIdx, tf) 打包进单个无符号 uint32：
 * - chunkIdx 占高 22 位（支持最多 4,194,303 个 chunk）
 * - tf 占低 10 位（上限 1023；BM25 在 k1=1.2 下 tf>50 已趋于饱和）
 * 相比嵌套 Map<number, number>，每个词项省去 V8 Map 实例开销，单条 posting 从 ~32B 降至 4B。
 */
export function packPosting(chunkIdx: number, tf: number): number {
  const clampedTf = tf > POSTING_TF_MAX ? POSTING_TF_MAX : tf < 1 ? 1 : tf | 0;
  return (((chunkIdx << POSTING_TF_BITS) | clampedTf) >>> 0);
}

export function unpackPostingDocIdx(packed: number): number {
  return packed >>> POSTING_TF_BITS;
}

export function unpackPostingTf(packed: number): number {
  return packed & POSTING_TF_MASK;
}

type InvertedIndex = Map<string, Uint32Array>;
type MutableInvertedIndex = Map<string, number[]>;

const INDEX_BUILD_BATCH = 1500;
const INDEX_MERGE_BATCH = 5000;

/** 让出事件循环一次（宏任务），避免长 CPU 循环冻结整个服务 */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** 把单个 chunk 的词项写入可变倒排索引（globalIndex = 该 chunk 在 pool 中的下标） */
function indexChunkIntoMutable(
  idx: MutableInvertedIndex,
  chunk: RagChunk,
  globalIndex: number,
  sourceTfCache: Map<string, Map<string, number>>,
): void {
  const tfMap = collectIndexTermTf(chunk.content);
  const raw = chunk.metadata.source || "";
  const sec = chunk.metadata.section || "";
  const cacheKey = `${raw}\u0000${sec}`;
  let extra = sourceTfCache.get(cacheKey);
  if (!extra) {
    const src = path.basename(raw.replace(/\\/g, "/"));
    const bib = resolveBibEntry(raw);
    const title = bib?.bib?.title || "";
    if (title || src) {
      const extraBits = [`${title} ${src.replace(/\.pdf$/i, "")}`];
      if (sec) extraBits.push(sec);
      extra = collectIndexTermTf(extraBits.join(" "));
    } else {
      extra = new Map();
    }
    sourceTfCache.set(cacheKey, extra);
  }
  for (const [term, tf] of extra) {
    tfMap.set(term, (tfMap.get(term) || 0) + tf * 3);
  }
  for (const [term, tf] of tfMap) {
    let posting = idx.get(term);
    if (!posting) {
      posting = [];
      idx.set(term, posting);
    }
    posting.push(packPosting(globalIndex, tf));
  }
}

/**
 * 文件名 / 论文题名命中加权（补 chunk 正文 BM25 盲区）
 * 原地修改 scores；按 source 缓存题名/文件名计算（800 篇论文不必重复算 8 万次）
 */
function applyMetadataBoost(
  scores: number[],
  chunks: RagChunk[],
  query: string,
  terms: string[],
): void {
  const qLower = query.toLowerCase().trim();
  const meaningful = terms.filter((t) => t.length >= 2);
  if (meaningful.length === 0 && qLower.length < 2) return;

  const needle = qLower.length >= 4 ? qLower.slice(0, Math.min(32, qLower.length)) : "";
  const needleNoSpace = needle ? needle.replace(/\s+/g, "") : "";
  const boostBySource = new Map<string, number>();

  for (let i = 0; i < chunks.length; i++) {
    const raw = chunks[i].metadata.source || "";
    let boost = boostBySource.get(raw);
    if (boost === undefined) {
      const src = path.basename(raw.replace(/\\/g, "/")).toLowerCase();
      const bib = resolveBibEntry(raw);
      const title = (bib?.bib?.title || "").toLowerCase();
      boost = 0;
      if (src || title) {
        for (const t of meaningful) {
          if (src.includes(t)) boost += 1.5;
          if (title.includes(t)) boost += 2.5;
        }
        if (needle) {
          if (title.includes(needle)) boost += 4;
          if (src.includes(needleNoSpace)) boost += 2;
        }
      }
      boostBySource.set(raw, boost);
    }
    if (boost > 0) scores[i] += boost;
  }
  applyPhraseBoost(scores, chunks, query);
}

/** 连续短语命中正文/题名：中文整词 + 英文实词二元组（补单字/单词 BM25） */
function applyPhraseBoost(scores: number[], chunks: RagChunk[], query: string): void {
  const cjkPhrases = extractCjkPhrases(query);
  const words = query.toLowerCase().match(/[a-z][a-z0-9\-]{3,}/g) || [];
  const engPhrases: { raw: string; noSpace: string }[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    const p = `${words[i]} ${words[i + 1]}`;
    engPhrases.push({ raw: p, noSpace: p.replace(/\s+/g, "") });
  }
  if (cjkPhrases.length === 0 && engPhrases.length === 0) return;

  const sourceMetaCache = new Map<
    string,
    { src: string; srcLower: string; title: string; titleLower: string }
  >();
  const getSourceMeta = (raw: string) => {
    let m = sourceMetaCache.get(raw);
    if (!m) {
      const src = path.basename(raw.replace(/\\/g, "/"));
      const bib = resolveBibEntry(raw);
      const title = bib?.bib?.title || "";
      m = { src, srcLower: src.toLowerCase(), title, titleLower: title.toLowerCase() };
      sourceMetaCache.set(raw, m);
    }
    return m;
  };

  if (cjkPhrases.length > 0) {
    for (let i = 0; i < chunks.length; i++) {
      const { src, title } = getSourceMeta(chunks[i].metadata.source || "");
      let head: string | null = null;
      let extra = 0;
      for (const phrase of cjkPhrases) {
        if (title.includes(phrase)) {
          extra += 4;
        } else if (src.includes(phrase)) {
          extra += 2.5;
        } else if (scores[i] > 0) {
          if (head === null) head = (chunks[i].content || "").slice(0, 1600);
          if (head.includes(phrase)) extra += 2.5;
        }
      }
      if (extra > 0) scores[i] += extra;
    }
  }

  if (engPhrases.length > 0) {
    for (let i = 0; i < chunks.length; i++) {
      const { srcLower, titleLower } = getSourceMeta(chunks[i].metadata.source || "");
      let headLower: string | null = null;
      let extra = 0;
      for (const p of engPhrases) {
        if (titleLower.includes(p.raw)) {
          extra += 3.5;
        } else if (srcLower.includes(p.noSpace)) {
          extra += 2;
        } else if (scores[i] > 0) {
          if (headLower === null) headLower = (chunks[i].content || "").slice(0, 1600).toLowerCase();
          if (headLower.includes(p.raw)) extra += 2;
        }
      }
      if (extra > 0) scores[i] += extra;
    }
  }
}

/** Top 结果轻量词重叠重排（不调用 LLM） */
function lexicalRerank(chunks: RagChunk[], query: string, terms: string[]): RagChunk[] {
  if (chunks.length <= 1) return chunks;
  const meaningful = terms.filter((t) => t.length >= 2).slice(0, 24);
  const phrases = extractCjkPhrases(query);
  if (meaningful.length === 0 && phrases.length === 0) return chunks;
  const qLower = query.toLowerCase();

  const scored = chunks.map((c, idx) => {
    const src = path.basename((c.metadata.source || "").replace(/\\/g, "/")).toLowerCase();
    const bib = resolveBibEntry(c.metadata.source);
    const title = (bib?.bib?.title || "").toLowerCase();
    const head = (c.content || "").toLowerCase().slice(0, 800);
    let s = 0;
    for (const t of meaningful) {
      if (title.includes(t)) s += 3;
      if (src.includes(t)) s += 2;
      if (head.includes(t)) s += 1;
    }
    s += cjkPhraseHits(title, phrases) * 5;
    s += cjkPhraseHits(head, phrases) * 3;
    if (qLower.length >= 4 && title.includes(qLower.slice(0, 24))) s += 4;
    if (c.metadata.category === EXTERNAL_ABSTRACT_CATEGORY) s *= 0.7;
    return { c, s, idx };
  });
  scored.sort((a, b) => b.s - a.s || a.idx - b.idx);
  // 重排分全 0 则保持原序
  if (scored.every((x) => x.s === 0)) return chunks;
  return scored.map((x) => x.c);
}

/** 协作式构建紧凑倒排索引：单块连续 Uint32Array 共享 subarray 视图，省去十万个独立 TypedArray 对象头 */
async function buildInvertedIndexAsync(chunks: RagChunk[]): Promise<InvertedIndex> {
  const mutable: MutableInvertedIndex = new Map();
  const sourceTfCache = new Map<string, Map<string, number>>();
  for (let i = 0; i < chunks.length; i++) {
    indexChunkIntoMutable(mutable, chunks[i], i, sourceTfCache);
    if (i > 0 && i % INDEX_BUILD_BATCH === 0) await yieldToEventLoop();
  }
  sourceTfCache.clear();

  let totalPostings = 0;
  for (const list of mutable.values()) totalPostings += list.length;
  const slab = new Uint32Array(totalPostings);

  const idx: InvertedIndex = new Map();
  let pos = 0;
  let n = 0;
  for (const [term, list] of mutable) {
    const len = list.length;
    for (let k = 0; k < len; k++) slab[pos + k] = list[k];
    idx.set(term, slab.subarray(pos, pos + len));
    pos += len;
    mutable.delete(term);
    if (++n % INDEX_MERGE_BATCH === 0) await yieldToEventLoop();
  }
  return idx;
}

const INV_MAGIC = 0x564e4947; // "GINV" LE
const INV_VERSION = 1;
const INV_HEADER_BYTES = 20;

/**
 * 将倒排索引序列化为自校验二进制 Buffer（.inv 格式）：
 * Header (20B): [magic:u32, version:u32=1, chunkCount:u32, jsonByteSize:u32, termCount:u32]
 * MetaTable (termCount * 8B): [strByteLen:u32, postingLen:u32] * termCount
 * StringTable (aligned to 4B): UTF-8 term bytes
 * PostingSlab (totalPostings * 4B): uint32LE packed postings
 */
export function serializeInvertedIndex(
  idx: InvertedIndex,
  chunkCount: number,
  jsonByteSize: number,
): Buffer {
  const termCount = idx.size;
  const strBufs: Buffer[] = new Array(termCount);
  let totalStrBytes = 0;
  let totalPostings = 0;
  let i = 0;
  for (const [term, posting] of idx) {
    const sb = Buffer.from(term, "utf-8");
    strBufs[i++] = sb;
    totalStrBytes += sb.byteLength;
    totalPostings += posting.length;
  }
  const metaOffset = INV_HEADER_BYTES;
  const strOffset = metaOffset + termCount * 8;
  const postingOffset = (strOffset + totalStrBytes + 3) & ~3;
  const totalBytes = postingOffset + totalPostings * 4;

  const buf = Buffer.allocUnsafe(totalBytes);
  buf.fill(0, strOffset + totalStrBytes, postingOffset);
  buf.writeUInt32LE(INV_MAGIC, 0);
  buf.writeUInt32LE(INV_VERSION, 4);
  buf.writeUInt32LE(chunkCount >>> 0, 8);
  buf.writeUInt32LE(jsonByteSize >>> 0, 12);
  buf.writeUInt32LE(termCount >>> 0, 16);

  let mPos = metaOffset;
  let sPos = strOffset;
  let pPos = postingOffset;
  i = 0;
  for (const [, posting] of idx) {
    const sb = strBufs[i++];
    const df = posting.length;
    buf.writeUInt32LE(sb.byteLength, mPos);
    buf.writeUInt32LE(df, mPos + 4);
    mPos += 8;

    sb.copy(buf, sPos);
    sPos += sb.byteLength;

    const srcBytes = Buffer.from(posting.buffer, posting.byteOffset, df * 4);
    srcBytes.copy(buf, pPos);
    pPos += df * 4;
  }
  return buf;
}

/**
 * 从 .inv 二进制 Buffer 零拷贝还原倒排索引（若 chunkCount 或 jsonByteSize 不匹配则返回 null 触发自动重建）
 */
export function deserializeInvertedIndex(
  buf: Buffer,
  expectedChunkCount: number,
  expectedJsonByteSize: number,
): InvertedIndex | null {
  if (buf.byteLength < INV_HEADER_BYTES) return null;
  if (buf.readUInt32LE(0) !== INV_MAGIC || buf.readUInt32LE(4) !== INV_VERSION) return null;
  const chunkCount = buf.readUInt32LE(8);
  const jsonByteSize = buf.readUInt32LE(12);
  if (chunkCount !== (expectedChunkCount >>> 0) || jsonByteSize !== (expectedJsonByteSize >>> 0)) {
    return null;
  }
  const termCount = buf.readUInt32LE(16);
  const metaOffset = INV_HEADER_BYTES;
  const strOffset = metaOffset + termCount * 8;
  if (buf.byteLength < strOffset) return null;

  let totalStrBytes = 0;
  let totalPostings = 0;
  for (let i = 0; i < termCount; i++) {
    const mPos = metaOffset + i * 8;
    totalStrBytes += buf.readUInt32LE(mPos);
    totalPostings += buf.readUInt32LE(mPos + 4);
  }
  const postingOffset = (strOffset + totalStrBytes + 3) & ~3;
  if (buf.byteLength < postingOffset + totalPostings * 4) return null;

  const slab = new Uint32Array(totalPostings);
  if (totalPostings > 0) {
    const dstBytes = Buffer.from(slab.buffer, slab.byteOffset, totalPostings * 4);
    buf.copy(dstBytes, 0, postingOffset, postingOffset + totalPostings * 4);
  }

  const idx: InvertedIndex = new Map();
  let sPos = strOffset;
  let pIdx = 0;
  for (let i = 0; i < termCount; i++) {
    const mPos = metaOffset + i * 8;
    const sLen = buf.readUInt32LE(mPos);
    const df = buf.readUInt32LE(mPos + 4);
    const term = buf.toString("utf-8", sPos, sPos + sLen);
    sPos += sLen;
    idx.set(term, slab.subarray(pIdx, pIdx + df));
    pIdx += df;
  }
  return idx;
}

/**
 * 把分类倒排索引按 offset 合并进目标索引——避免对全库重新分词（最重的 CPU）。
 * 分批让出事件循环。
 */
async function mergeInvertedIndexInto(
  target: InvertedIndex,
  src: InvertedIndex,
  offset: number,
): Promise<void> {
  let n = 0;
  for (const [term, posting] of src) {
    const len = posting.length;
    if (len === 0) continue;
    const existing = target.get(term);
    if (!existing || existing.length === 0) {
      if (offset === 0) {
        target.set(term, posting);
      } else {
        const shifted = new Uint32Array(len);
        for (let k = 0; k < len; k++) {
          const packed = posting[k];
          shifted[k] = packPosting(unpackPostingDocIdx(packed) + offset, unpackPostingTf(packed));
        }
        target.set(term, shifted);
      }
    } else {
      const combined = new Uint32Array(existing.length + len);
      combined.set(existing, 0);
      for (let k = 0; k < len; k++) {
        const packed = posting[k];
        combined[existing.length + k] = packPosting(
          unpackPostingDocIdx(packed) + offset,
          unpackPostingTf(packed),
        );
      }
      target.set(term, combined);
    }
    if (++n % INDEX_MERGE_BATCH === 0) await yieldToEventLoop();
  }
}

/**
 * 零拷贝浅克隆 base 索引并增量叠加 extra 索引（仅复制 extra 命中的少量词项，不重扫 base）。
 */
function mergeInvertedIndexWithOffset(
  base: InvertedIndex,
  extra: InvertedIndex,
  offset: number,
): InvertedIndex {
  if (extra.size === 0) return base;
  const out: InvertedIndex = new Map(base);
  for (const [term, posting] of extra) {
    const len = posting.length;
    if (len === 0) continue;
    const existing = out.get(term);
    if (!existing || existing.length === 0) {
      const shifted = new Uint32Array(len);
      for (let k = 0; k < len; k++) {
        const packed = posting[k];
        shifted[k] = packPosting(unpackPostingDocIdx(packed) + offset, unpackPostingTf(packed));
      }
      out.set(term, shifted);
    } else {
      const combined = new Uint32Array(existing.length + len);
      combined.set(existing, 0);
      for (let k = 0; k < len; k++) {
        const packed = posting[k];
        combined[existing.length + k] = packPosting(
          unpackPostingDocIdx(packed) + offset,
          unpackPostingTf(packed),
        );
      }
      out.set(term, combined);
    }
  }
  return out;
}

export function bm25FromIndex(
  idx: InvertedIndex,
  chunks: RagChunk[],
  terms: string[],
  weights?: Map<string, number>,
): number[] {
  const N = chunks.length;
  const scores = new Float32Array(N);
  if (N === 0 || terms.length === 0) return Array.from(scores);
  let totalLen = 0;
  for (let i = 0; i < N; i++) {
    totalLen += Math.max(1, chunks[i].content.length);
  }
  const avgdl = totalLen / N;
  for (const t of terms) {
    const posting = idx.get(t);
    if (!posting || posting.length === 0) continue;
    const df = posting.length;
    const idf = Math.log((N - df + 0.5) / (df + 0.5) + 1);
    if (idf <= 0) continue;
    const w = weights?.get(t) ?? 1;
    for (let k = 0; k < df; k++) {
      const packed = posting[k];
      const chunkIdx = unpackPostingDocIdx(packed);
      const tf = unpackPostingTf(packed);
      const dl = Math.max(1, chunks[chunkIdx].content.length);
      scores[chunkIdx] += w * idf * ((tf * (BM25_K1 + 1)) / (tf + BM25_K1 * (1 - BM25_B + BM25_B * (dl / avgdl))));
    }
  }
  return Array.from(scores);
}

function applyCorpusPenalties(fused: number[], chunks: RagChunk[], queryHints: string[]): void {
  for (let i = 0; i < chunks.length; i++) {
    if (fused[i] <= 0) continue;
    const refM = referencesScoreMultiplier(chunks[i].content, chunks[i].metadata.pageStart);
    const absM = externalAbstractScoreMultiplier(chunks[i].metadata.category, queryHints);
    fused[i] *= refM * absM;
  }
}

// ── RRF / 去重 ────────────────────────────────────────────────────────────

/**
 * 零对象分配降序排列：只对正分项（及极少数负分项）排序，0 分项直接按原下标升序拼接，
 * 省去全池数万个 `{ s, i }` 临时对象分配与 0 分项无效比较。
 */
function argsortDescending(scores: number[]): number[] {
  const n = scores.length;
  const pos: number[] = [];
  const zeros: number[] = [];
  const neg: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = scores[i];
    if (s > 0) pos.push(i);
    else if (s === 0) zeros.push(i);
    else neg.push(i);
  }
  pos.sort((a, b) => scores[b] - scores[a] || a - b);
  if (neg.length > 1) neg.sort((a, b) => scores[b] - scores[a] || a - b);
  if (zeros.length === 0 && neg.length === 0) return pos;
  if (pos.length === 0 && neg.length === 0) return zeros;
  return [...pos, ...zeros, ...neg];
}

function ranksFromScores(scores: number[], zeroAsMissing: boolean): number[] {
  const n = scores.length;
  const rank = new Array<number>(n).fill(n + RRF_K);
  if (zeroAsMissing) {
    const pos: number[] = [];
    for (let i = 0; i < n; i++) {
      if (scores[i] > 0) pos.push(i);
    }
    pos.sort((a, b) => scores[b] - scores[a] || a - b);
    for (let i = 0; i < pos.length; i++) {
      rank[pos[i]] = i + 1;
    }
    return rank;
  }
  const order = argsortDescending(scores);
  let pos = 1;
  for (const docIdx of order) {
    rank[docIdx] = pos;
    pos++;
  }
  return rank;
}

const RRF_SCORE_SCALE = 600;

function rrfFromRanks(rankLists: number[][], listWeights?: number[]): number[] {
  const n = rankLists[0]?.length ?? 0;
  const out = new Array<number>(n).fill(0);
  for (let l = 0; l < rankLists.length; l++) {
    const ranks = rankLists[l];
    const w = (listWeights?.[l] ?? 1) * RRF_SCORE_SCALE;
    for (let i = 0; i < n; i++) {
      const r = ranks[i];
      if (r <= n) out[i] += w / (RRF_K + r);
    }
  }
  return out;
}

/**
 * 当 Top 结果全部落在单一分类时，用**已按相关性排序**的候选池中得分最高的异类块替换末位。
 * 调用方须保证 `rankedCandidates` 已按相关性降序排列且仅含正得分候选。
 */
export function diversifyByCategory(
  topChunks: RagChunk[],
  rankedCandidates: RagChunk[],
): RagChunk[] {
  if (topChunks.length < 3) return topChunks;
  const topCats = new Set(topChunks.map((c) => c.metadata.category));
  if (topCats.size >= 2) return topChunks;
  const topSet = new Set(topChunks);
  const bestOther = rankedCandidates.find(
    (c) => !topCats.has(c.metadata.category) && !topSet.has(c),
  );
  if (!bestOther) return topChunks;
  const result = topChunks.slice(0, -1);
  result.push(bestOther);
  return result;
}

const DEFAULT_PAPER_LIMIT = 12;

/** 先按篇收窄，再把这些篇的片段交回原来的块排序。 */
function maybeRestrictToPapers(
  order: number[],
  pool: RagChunk[],
  scores: number[],
  query: string,
  enabled: boolean,
  paperLimit: number,
): number[] {
  if (!enabled || order.length === 0) return order;
  const phrases = extractCjkPhrases(query);
  // 提取查询中的特征拉丁/化学符号词及跨语种实词（用于中搜英 PDF 篇卡对齐，防止纯英文 PDF 因 0 中文词组被淘汰）
  const expandedEnTerms = buildRagSearchTerms(query).filter(
    (t) => /^[a-z0-9][a-z0-9\-+]{2,}$/i.test(t) && !/^(the|and|for|with|from|review|study|based)$/i.test(t),
  );
  const titleHits = new Array<number>(pool.length).fill(0);
  const abstractHits = new Array<number>(pool.length).fill(0);
  const bodyHits = new Array<number>(pool.length).fill(0);
  const year: Array<number | undefined> = new Array(pool.length);
  const citedBy: Array<number | undefined> = new Array(pool.length);
  const impactFactor: Array<number | undefined> = new Array(pool.length);
  const seen = new Map<string, BibEntry | undefined>();
  for (const i of order) {
    const src = pool[i]?.metadata.source || "";
    if (!seen.has(src)) seen.set(src, resolveBibEntry(src));
    const bib = seen.get(src);
    // 同时纳入 bib.title 与 PDF 文件名（实验室大量英文 PDF 采用中文文件名）
    const titleAndSrc = `${bib?.bib?.title || ""} ${src}`;
    const titleLower = titleAndSrc.toLowerCase();
    const abstractText = bib?.bib?.abstract || "";
    const bodySlice = (pool[i]?.content || "").slice(0, 1600);

    let tHits = cjkPhraseHits(titleAndSrc, phrases);
    if (expandedEnTerms.length > 0) {
      let enMatched = 0;
      for (const et of expandedEnTerms) {
        if (titleLower.includes(et)) enMatched++;
      }
      // 至少命中 2 个英文特征词（或高特异度化学代号）折算为标题短语命中
      if (enMatched >= 2) tHits += Math.min(2, Math.floor(enMatched / 2));
    }

    titleHits[i] = tHits;
    abstractHits[i] = abstractText ? cjkPhraseHits(abstractText, phrases) : 0;
    bodyHits[i] = cjkPhraseHits(bodySlice, phrases);
    year[i] = bib?.bib?.year;
    citedBy[i] = bib?.citedByCount;
    impactFactor[i] = bib?.impactFactor;
  }
  return restrictOrderToTopPapers({
    order,
    sources: pool.map((c) => c.metadata.source),
    scores,
    paperLimit,
    titlePhraseHits: titleHits,
    abstractPhraseHits: abstractHits,
    bodyPhraseHits: bodyHits,
    year,
    citedBy,
    impactFactor,
  });
}

function diversifyBySource(order: number[], chunks: RagChunk[], limit: number, maxPerSource: number): RagChunk[] {
  const perSource = new Map<string, number>();
  const out: RagChunk[] = [];
  for (const idx of order) {
    const raw = chunks[idx].metadata.source || "unknown";
    const src = path.basename(raw.replace(/\\/g, "/"));
    const c = (perSource.get(src) ?? 0) + 1;
    if (c > maxPerSource) continue;
    perSource.set(src, c);
    out.push(chunks[idx]);
    if (out.length >= limit) break;
  }
  return out;
}

function reorderByCategoryHints(chunks: RagChunk[], hints: string[]): RagChunk[] {
  if (hints.length === 0 || chunks.length <= 1) return chunks;
  const hintSet = new Set(hints);
  const primary: RagChunk[] = [];
  const rest: RagChunk[] = [];
  for (const c of chunks) {
    if (hintSet.has(c.metadata.category)) primary.push(c);
    else rest.push(c);
  }
  if (primary.length === 0) return chunks;
  return [...primary, ...rest];
}

function finalizeSearchResults(
  chunks: RagChunk[],
  limit: number,
  hints: string[],
  query?: string,
  terms?: string[],
): RagChunk[] {
  let out = reorderByCategoryHints(chunks, hints);
  if (query && terms && terms.length > 0) {
    out = lexicalRerank(out, query, terms);
    // 分类提示后再过一次，避免重排把跑题类顶回 Top1
    out = reorderByCategoryHints(out, hints);
  }
  return out.slice(0, limit);
}

// ── LocalRAG 主类 ────────────────────────────────────────────────────────

export class LocalRAG {
  private chunks: RagChunk[] | null = null;
  private categoryChunks = new Map<string, RagChunk[]>();
  private categoryIndexes = new Map<string, InvertedIndex>();
  private embCategoryMap = new Map<string, string>(); // chunk category → emb category
  private allChunksCache: RagChunk[] | null = null;
  private allIndexCache: InvertedIndex | null = null;
  // 与 allChunksCache 对齐：每个全局 chunk 的 (emb 分类, 分类内下标)，用于按需取向量
  private allEmbRefCache: { category: string; localIndex: number }[] | null = null;
  // query 文本 → 向量的 LRU 缓存（避免重复 query 的 embedding 网络往返）
  private embQueryCache = new Map<string, number[]>();
  /** embedding 接口超时/断网时的短熔断截止时间戳，避免 multiQuery 连续卡死 40s+ */
  private embCircuitOpenUntil = 0;
  // 加载去重：避免 warmup 与检索并发触发重复的索引构建
  private categoryLoadInFlight = new Map<string, Promise<void>>();
  private allLoadInFlight: Promise<{ chunks: RagChunk[]; index: InvertedIndex }> | null = null;
  // 多分类子集检索缓存（key = 排序后的分类列表）
  private subsetCache = new Map<
    string,
    { chunks: RagChunk[]; index: InvertedIndex; embRef: { category: string; localIndex: number }[] }
  >();
  /** 分类访问序（末尾=最近使用），配合 RAG_CATEGORY_CACHE_MAX 做 LRU 淘汰 */
  private categoryAccessOrder: string[] = [];
  /** 当前检索正在使用的分类引用计数，淘汰时跳过（避免并发踩踏或向量打分前提前关闭 .emb fd） */
  private categoryPin = new Map<string, number>();
  /** 轻量缓存「外部摘要」原始 chunks，供 attachPreferredAbstracts 按 preferredCategory 增量叠加，不挤占主分类 LRU 槽位 */
  private externalAbstractChunksCache: RagChunk[] | null = null;
  private categoriesCache: string[] | null = null;
  private indexPath = resolveProjectRuntimePath("data", "index.json");
  private embStore = new EmbeddingStore();
  /** query 向量与索引 .emb 维度不一致时只告警一次（换 model 未重建会触发） */
  private embDimMismatchWarned = false;

  private getCategoryIndexPath(category: string): string {
    const cat = resolveRagCategoryName(category) ?? category;
    return resolveProjectRuntimePath("data", `index_${cat}.json`);
  }

  private getCategoryInvCandidatePaths(category: string): string[] {
    const cat = resolveRagCategoryName(category) ?? category;
    const primary = resolveProjectRuntimePath("data", `index_${cat}.inv`);
    const localFallback = path.join(process.cwd(), "data", `index_${cat}.inv`);
    return primary === localFallback ? [primary] : [primary, localFallback];
  }

  /** 列出所有可用的分类（含「未分类」，确保根目录 PDF 也能进检索） */
  async getCategories(): Promise<string[]> {
    if (this.categoriesCache) return this.categoriesCache;
    const cats = await listKnowledgeCategories(true);
    this.categoriesCache = cats;
    return cats;
  }

  /**
   * 预热（RAG_WARMUP）：
   * - light（默认）：只加载书目元数据 + 分类列表，不灌全库 chunks
   * - full：预加载全库（内存峰值高，适合大内存机）
   * - off / 0：跳过
   */
  async warmup(): Promise<{ chunks: number; ms: number; mode: string }> {
    const t0 = Date.now();
    const mode = ragWarmupMode();
    if (mode === "off") return { chunks: 0, ms: Date.now() - t0, mode };
    await ensureBibMapLoaded();
    if (mode === "light") {
      const cats = await this.getCategories();
      return { chunks: 0, ms: Date.now() - t0, mode: `${mode}:${cats.length}cats` };
    }
    const { chunks } = await this.ensureAllLoaded();
    return { chunks: chunks.length, ms: Date.now() - t0, mode };
  }

  private touchCategory(category: string): void {
    const i = this.categoryAccessOrder.indexOf(category);
    if (i >= 0) this.categoryAccessOrder.splice(i, 1);
    this.categoryAccessOrder.push(category);
  }

  /** 卸载单个分类的文本/倒排/.emb 句柄，并失效依赖它的全库/子集缓存 */
  private unloadCategory(category: string): void {
    this.categoryChunks.delete(category);
    this.categoryIndexes.delete(category);
    this.embCategoryMap.delete(category);
    this.embStore.unload(category);
    if (category === EXTERNAL_ABSTRACT_CATEGORY) {
      this.externalAbstractChunksCache = null;
    }
    const i = this.categoryAccessOrder.indexOf(category);
    if (i >= 0) this.categoryAccessOrder.splice(i, 1);
    this.allChunksCache = null;
    this.allIndexCache = null;
    this.allEmbRefCache = null;
    for (const key of Array.from(this.subsetCache.keys())) {
      if (key.split("\u0000").includes(category) || category === EXTERNAL_ABSTRACT_CATEGORY) {
        this.subsetCache.delete(key);
      }
    }
  }

  private pinCategory(category: string): void {
    this.categoryPin.set(category, (this.categoryPin.get(category) ?? 0) + 1);
  }

  private unpinCategory(category: string): void {
    const next = (this.categoryPin.get(category) ?? 0) - 1;
    if (next <= 0) this.categoryPin.delete(category);
    else this.categoryPin.set(category, next);
  }

  private isCategoryPinned(category: string): boolean {
    return (this.categoryPin.get(category) ?? 0) > 0;
  }

  private evictCategoriesIfNeeded(): void {
    const max = ragCategoryCacheMax();
    if (max === 0) return;
    while (this.categoryChunks.size > max) {
      let victim: string | null = null;
      for (const cat of this.categoryAccessOrder) {
        if (this.isCategoryPinned(cat)) continue;
        if (!this.categoryChunks.has(cat)) continue;
        victim = cat;
        break;
      }
      if (!victim) break; // 均在 pin 中，允许暂时超限
      this.unloadCategory(victim);
    }
  }

  /** 异步加载单个分类的索引（仅文本 + 倒排索引，不含 embedding），并发去重 */
  private async ensureCategoryLoaded(category: string): Promise<void> {
    const cat = resolveRagCategoryName(category) ?? category;
    if (this.categoryChunks.has(cat)) {
      this.touchCategory(cat);
      return;
    }
    const existing = this.categoryLoadInFlight.get(cat);
    if (existing) {
      await existing;
      this.touchCategory(cat);
      return;
    }
    const p = this.loadCategory(cat);
    this.categoryLoadInFlight.set(cat, p);
    try {
      await p;
      this.touchCategory(cat);
      this.evictCategoriesIfNeeded();
    } finally {
      this.categoryLoadInFlight.delete(cat);
    }
  }

  private async loadCategory(category: string): Promise<void> {
    const cat = resolveRagCategoryName(category) ?? category;
    if (this.categoryChunks.has(cat)) return;
    const catPath = this.getCategoryIndexPath(cat);

    if (fs.existsSync(catPath)) {
      try {
        const rawBuf = await fsp.readFile(catPath);
        const jsonByteSize = rawBuf.byteLength;
        const parsed = JSON.parse(rawBuf.toString("utf-8")) as RagChunk[];
        const chunks = parsed.filter((c) => c?.content && String(c.content).trim().length > 0);

        let index: InvertedIndex | null = null;
        const invPaths = this.getCategoryInvCandidatePaths(cat);
        for (const invPath of invPaths) {
          if (!fs.existsSync(invPath)) continue;
          try {
            const invBuf = await fsp.readFile(invPath);
            index = deserializeInvertedIndex(invBuf, chunks.length, jsonByteSize);
            if (index) break;
          } catch {
            /* .inv 损坏或过期，忽略并重建 */
          }
        }

        if (!index) {
          index = await buildInvertedIndexAsync(chunks); // 协作式，不冻结事件循环
          try {
            const serialized = serializeInvertedIndex(index, chunks.length, jsonByteSize);
            for (const invPath of invPaths) {
              try {
                const dir = path.dirname(invPath);
                if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
                await fsp.writeFile(invPath, serialized);
                break;
              } catch {
                /* 若外部数据盘只读，回退写到仓库 data/ */
              }
            }
          } catch {
            /* 持久化失败不影响内存索引正常使用 */
          }
        }

        this.categoryChunks.set(cat, chunks);
        this.categoryIndexes.set(cat, index);
        return;
      } catch (e) {
        log.fail(`failed to load category index [${cat}]`, e);
      }
    }
    // 回退：从主索引中过滤
    await this.ensureLoaded();
    if (this.chunks) {
      const filtered = this.chunks.filter(
        (c) => c.metadata.category === cat || c.metadata.category === category,
      );
      this.categoryChunks.set(cat, filtered);
      this.categoryIndexes.set(cat, await buildInvertedIndexAsync(filtered));
    }
  }

  private async ensureLoaded(): Promise<void> {
    if (this.chunks) return;
    const cats = await this.getCategories();
    if (cats.length > 0) {
      this.chunks = [];
      return;
    }
    if (fs.existsSync(this.indexPath)) {
      try {
        const raw = await fsp.readFile(this.indexPath, "utf-8");
        const parsed = JSON.parse(raw) as RagChunk[];
        this.chunks = Array.isArray(parsed)
          ? parsed.filter((c) => c?.content && String(c.content).trim().length > 0)
          : [];
      } catch (e) {
        log.fail("failed to load RAG index", e);
        this.chunks = [];
      }
    } else {
      this.chunks = [];
    }
  }

  /** 预加载+缓存全库 chunks + 倒排索引（并发去重） */
  private async ensureAllLoaded(): Promise<{ chunks: RagChunk[]; index: InvertedIndex }> {
    if (this.allChunksCache && this.allIndexCache) {
      return { chunks: this.allChunksCache, index: this.allIndexCache };
    }
    if (this.allLoadInFlight) return this.allLoadInFlight;
    const p = this.loadAll();
    this.allLoadInFlight = p;
    try {
      return await p;
    } finally {
      this.allLoadInFlight = null;
    }
  }

  private async loadAll(): Promise<{ chunks: RagChunk[]; index: InvertedIndex }> {
    if (this.allChunksCache && this.allIndexCache) {
      return { chunks: this.allChunksCache, index: this.allIndexCache };
    }
    const cats = await this.getCategories();
    if (cats.length > 0) {
      const all: RagChunk[] = [];
      const embRef: { category: string; localIndex: number }[] = [];
      const allIndex: InvertedIndex = new Map();
      for (const cat of cats) {
        await this.ensureCategoryLoaded(cat);
        const c = this.categoryChunks.get(cat);
        if (c) {
          await this.ensureEmbeddingsLoaded(cat);
          // 用分类倒排索引按 offset 合并，避免对全库重新分词
          const catIdx = this.categoryIndexes.get(cat);
          if (catIdx) await mergeInvertedIndexInto(allIndex, catIdx, all.length);
          for (let j = 0; j < c.length; j++) embRef.push({ category: cat, localIndex: j });
          all.push(...c);
        }
      }
      this.allChunksCache = all;
      this.allEmbRefCache = embRef;
      this.allIndexCache = allIndex;
      return { chunks: all, index: allIndex };
    }
    await this.ensureLoaded();
    return { chunks: this.chunks || [], index: this.allIndexCache || new Map() };
  }

  /**
   * 加载指定分类子集：合并这几个分类的 chunks + 倒排索引 + embRef，按分类列表缓存。
   * 分类级 chunks/倒排索引复用 ensureCategoryLoaded 的缓存，仅子集的拼接/合并按需进行。
   */
  private async ensureSubsetLoaded(
    categories: string[],
  ): Promise<{ chunks: RagChunk[]; index: InvertedIndex; embRef: { category: string; localIndex: number }[] }> {
    const uniqueSorted = Array.from(new Set(categories)).sort();
    const key = uniqueSorted.join("\u0000");
    const cached = this.subsetCache.get(key);
    if (cached) {
      this.subsetCache.delete(key);
      this.subsetCache.set(key, cached); // 触摸为最近使用
      return cached;
    }

    const chunks: RagChunk[] = [];
    const embRef: { category: string; localIndex: number }[] = [];
    const index: InvertedIndex = new Map();
    for (const cat of uniqueSorted) this.pinCategory(cat);
    try {
      for (const cat of uniqueSorted) {
        await this.ensureCategoryLoaded(cat);
        const c = this.categoryChunks.get(cat);
        if (!c || c.length === 0) continue;
        await this.ensureEmbeddingsLoaded(cat);
        const catIdx = this.categoryIndexes.get(cat);
        if (catIdx) await mergeInvertedIndexInto(index, catIdx, chunks.length);
        for (let j = 0; j < c.length; j++) embRef.push({ category: cat, localIndex: j });
        chunks.push(...c);
      }
    } finally {
      for (const cat of uniqueSorted) this.unpinCategory(cat);
      this.evictCategoriesIfNeeded();
    }

    const baseResult = { chunks, index, embRef };
    const finalResult = await this.attachPreferredAbstracts(uniqueSorted, baseResult);
    if (finalResult.chunks.length > baseResult.chunks.length) {
      await this.ensureEmbeddingsLoaded(EXTERNAL_ABSTRACT_CATEGORY);
    }
    this.subsetCache.set(key, finalResult);
    if (this.subsetCache.size > SUBSET_CACHE_MAX) {
      this.subsetCache.delete(this.subsetCache.keys().next().value as string);
    }
    return finalResult;
  }

  /**
   * 轻量加载「外部摘要」原始 chunks，不构建全量倒排索引，也不挤占主分类 LRU 槽位。
   */
  private async getExternalAbstractChunks(): Promise<RagChunk[]> {
    const loaded = this.categoryChunks.get(EXTERNAL_ABSTRACT_CATEGORY);
    if (loaded) return loaded;
    if (this.externalAbstractChunksCache !== null) return this.externalAbstractChunksCache;

    const catPath = this.getCategoryIndexPath(EXTERNAL_ABSTRACT_CATEGORY);
    if (fs.existsSync(catPath)) {
      try {
        const raw = await fsp.readFile(catPath, "utf-8");
        const parsed = JSON.parse(raw) as RagChunk[];
        const chunks = Array.isArray(parsed)
          ? parsed.filter((c) => c?.content && String(c.content).trim().length > 0)
          : [];
        this.externalAbstractChunksCache = chunks;
        return chunks;
      } catch (e) {
        log.fail(`failed to load external abstract chunks`, e);
      }
    }
    this.externalAbstractChunksCache = [];
    return [];
  }

  /**
   * 范围检索时把「外部摘要」里 preferredCategory 命中的 chunk 增量并入池。
   * 仅对命中的少量外部摘要构建小索引并叠加到 base.index，绝不重扫主分类数万块文本。
   */
  private async attachPreferredAbstracts(
    scopeCats: string[],
    base: {
      chunks: RagChunk[];
      index: InvertedIndex;
      embRef: { category: string; localIndex: number }[];
    },
  ): Promise<{
    chunks: RagChunk[];
    index: InvertedIndex;
    embRef: { category: string; localIndex: number }[];
  }> {
    const targets = scopeCats.filter(
      (c) => c && c !== "全部" && c !== EXTERNAL_ABSTRACT_CATEGORY,
    );
    if (targets.length === 0) return base;

    const absAll = await this.getExternalAbstractChunks();
    if (absAll.length === 0) return base;

    const targetSet = new Set(targets);
    const already = new Set(base.chunks.map((c) => c.metadata.id));
    const matching: { chunk: RagChunk; localIndex: number }[] = [];
    for (let j = 0; j < absAll.length; j++) {
      const c = absAll[j]!;
      const pref = c.metadata.preferredCategory;
      if (!pref || !targetSet.has(pref)) continue;
      if (already.has(c.metadata.id)) continue;
      matching.push({ chunk: c, localIndex: j });
    }
    if (matching.length === 0) return base;

    const extraChunks = matching.map((m) => m.chunk);
    const extraIndex = await buildInvertedIndexAsync(extraChunks);
    const index = mergeInvertedIndexWithOffset(base.index, extraIndex, base.chunks.length);
    const chunks = [...base.chunks, ...extraChunks];
    const embRef = [
      ...base.embRef,
      ...matching.map((m) => ({
        category: EXTERNAL_ABSTRACT_CATEGORY,
        localIndex: m.localIndex,
      })),
    ];
    return { chunks, index, embRef };
  }

  /** 确保 .emb 已加载（延迟到语义搜索时才加载，getFullText 不触发） */
  private async ensureEmbeddingsLoaded(category: string): Promise<void> {
    if (!this.embStore.has(category)) return;
    if (this.embCategoryMap.has(category)) return; // 已加载
    await this.embStore.load(category);
    this.embCategoryMap.set(category, category);
  }

  /**
   * 按 pool 下标按需取 embedding（不再把全库向量灌入 JS 内存）。
   * - 指定分类：pool 即该分类 chunks，下标直接对应 .emb 顺序
   * - 全库：经 allEmbRefCache 映射回 (分类, 分类内下标)
   */
  private getPoolEmbedding(
    poolIndex: number,
    category: string | undefined,
    embRef: { category: string; localIndex: number }[] | null,
  ): number[] | null {
    if (category && category !== "全部") {
      return this.embStore.get(category, poolIndex);
    }
    const ref = embRef?.[poolIndex];
    if (!ref) return null;
    return this.embStore.get(ref.category, ref.localIndex);
  }

  async getEmbedding(text: string): Promise<number[]> {
    const apiKey = getEmbeddingApiKey();
    if (!apiKey) return [];
    const url = getEmbeddingsUrl();
    const model = getEmbeddingModel();
    const input = text.replace(/\n/g, " ").slice(0, getEmbeddingMaxChars());

    // 写作/检索预览常重复同一 query，缓存命中可省一次网络往返
    const cacheKey = `${model}\u0000${input}`;
    const cached = this.embQueryCache.get(cacheKey);
    if (cached) {
      this.embQueryCache.delete(cacheKey);
      this.embQueryCache.set(cacheKey, cached); // 触摸为最近使用
      return cached;
    }

    if (Date.now() < this.embCircuitOpenUntil) {
      return [];
    }

    try {
      const response = await fetchWithRetry(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, input }),
        },
        0,
        4500,
      );
      if (!response.ok) {
        const err = await response.text();
        log.warn("embedding API failed, lexical-only RAG", { detail: err.slice(0, 200) });
        if (response.status >= 500 || response.status === 429) {
          this.embCircuitOpenUntil = Date.now() + 60_000;
        }
        return [];
      }
      const result = (await response.json()) as { data?: { embedding?: number[] }[] };
      const emb = result.data?.[0]?.embedding;
      if (Array.isArray(emb) && emb.length > 0) {
        // 换 embedding model 却未重建索引时，query 向量维度与 .emb 不一致 → 向量静默失效退化为纯 BM25；
        // 一次性告警，避免每请求刷屏。
        if (!this.embDimMismatchWarned) {
          const indexDim = this.embStore.anyDim();
          if (indexDim > 0 && indexDim !== emb.length) {
            log.warn("query embedding dim mismatch with index .emb — vectors disabled, rebuild index", {
              queryDim: emb.length,
              indexDim,
              model,
            });
            this.embDimMismatchWarned = true;
          }
        }
        this.embQueryCache.set(cacheKey, emb);
        if (this.embQueryCache.size > EMB_QUERY_CACHE_MAX) {
          this.embQueryCache.delete(this.embQueryCache.keys().next().value as string);
        }
        return emb;
      }
      return [];
    } catch (e) {
      this.embCircuitOpenUntil = Date.now() + 60_000;
      log.fail("embedding generation error", e);
      return [];
    }
  }

  async search(
    query: string,
    options:
      | number
      | {
          limit?: number;
          category?: string;
          categories?: string[];
          maxPerSource?: number;
          /** 多 query：true=总开；false=关闭；默认 auto（弱召回才开） */
          multiQuery?: boolean | "auto";
          /** 先按篇保留，再在这些篇里取片段。写作和备文献开启。 */
          paperFirst?: boolean;
          paperLimit?: number;
        } = {},
  ): Promise<RagChunk[]> {
    let limit = 8;
    let category: string | undefined;
    let categories: string[] | undefined;
    let maxPerSource = DEFAULT_MAX_PER_SOURCE;
    let multiMode: boolean | "auto" = "auto";
    let paperFirst = false;
    let paperLimit = DEFAULT_PAPER_LIMIT;

    if (typeof options === "number") {
      limit = options;
    } else {
      limit = options.limit ?? 8;
      category = options.category;
      categories = options.categories;
      maxPerSource = options.maxPerSource ?? DEFAULT_MAX_PER_SOURCE;
      paperFirst = options.paperFirst === true;
      paperLimit = options.paperLimit ?? DEFAULT_PAPER_LIMIT;
      if (options.multiQuery === false) multiMode = false;
      else if (options.multiQuery === true) multiMode = true;
      else multiMode = "auto";
    }

    const q = query.trim();
    if (!q) return [];

    const resolvedCategory = resolveRagCategoryName(category);
    const resolvedCategories = categories
      ?.map((c) => resolveRagCategoryName(c))
      .filter((c): c is string => Boolean(c));

    const primary = await this.searchOnce(q, {
      limit,
      category: resolvedCategory,
      categories: resolvedCategories,
      maxPerSource,
      paperFirst,
      paperLimit,
    });

    const useMulti =
      multiMode === true
      || (multiMode === "auto" && shouldUseMultiQuery(q, primary, limit));

    if (!useMulti) return primary;

    const variants = expandRagQueries(q).filter((v) => v !== q);
    if (variants.length === 0) return primary;

    const perLimit = Math.max(limit * 2, 16);
    const lists = await Promise.all(
      variants.map((variant) =>
        this.searchOnce(variant, {
          limit: perLimit,
          category,
          categories,
          maxPerSource,
          paperFirst,
          paperLimit,
        }),
      ),
    );
    const hints = inferCategoriesFromQuery(q);
    const terms = buildRagSearchTerms(q);
    return finalizeSearchResults(
      rrfMergeChunkLists([primary, ...lists]),
      limit,
      hints,
      q,
      terms,
    );
  }

  /**
   * 批量检索多条 query：在全库流式模式下每个分类仅从磁盘加载一次 `.json` + `.emb`，
   * 避免多 query 并行时重复读取 GB 级向量索引，结果与逐条 search 等价。
   */
  async searchBatch(
    queries: string[],
    options: {
      limit?: number;
      category?: string;
      categories?: string[];
      maxPerSource?: number;
      paperFirst?: boolean;
      paperLimit?: number;
      multiQuery?: boolean | "auto";
    } = {},
  ): Promise<RagChunk[][]> {
    const cleaned = queries.map((q) => q.trim());
    if (cleaned.length === 0) return [];
    if (cleaned.length === 1) {
      return [cleaned[0] ? await this.search(cleaned[0], options) : []];
    }

    const limit = options.limit ?? 8;
    const maxPerSource = options.maxPerSource ?? DEFAULT_MAX_PER_SOURCE;
    const paperFirst = options.paperFirst === true;
    const paperLimit = options.paperLimit ?? DEFAULT_PAPER_LIMIT;
    const resolvedCategory = resolveRagCategoryName(options.category);
    const resolvedCategories = options.categories
      ?.map((c) => resolveRagCategoryName(c))
      .filter((c): c is string => Boolean(c));
    const scopeCats = resolvedCategories?.filter((c) => c && c !== "全部");
    const hasExplicitScope =
      Boolean(resolvedCategory && resolvedCategory !== "全部")
      || Boolean(scopeCats && scopeCats.length > 0);

    // 已有明确分类范围：固定分类后并行跑即可（不触发全库反复卸载重读）
    if (hasExplicitScope) {
      const toPin = resolvedCategory && resolvedCategory !== "全部"
        ? [resolvedCategory]
        : (scopeCats ?? []);
      for (const c of toPin) this.pinCategory(c);
      try {
        return await Promise.all(
          cleaned.map((q, idx) =>
            q
              ? this.search(q, {
                  ...options,
                  multiQuery: idx === 0 ? options.multiQuery : false,
                })
              : Promise.resolve([]),
          ),
        );
      } finally {
        for (const c of toPin) this.unpinCategory(c);
        this.evictCategoriesIfNeeded();
      }
    }

    // 全库无显式 scope：先检查 query 是否命中已有分类提示（如 荧光粉/烟花/茶学/热化学）。
    // 命中少量提示分类时直接 pin 住后走原 search（保留 hint 收窄精度与亚秒级速度）；
    // 仅当确实需要扫全库 9 分类时，才走单遍流式批扫描避免重复读盘。
    const cats = await this.getCategories();
    if (cats.length === 0) {
      return Promise.all(
        cleaned.map((q, idx) =>
          q
            ? this.search(q, {
                ...options,
                multiQuery: idx === 0 ? options.multiQuery : false,
              })
            : Promise.resolve([]),
        ),
      );
    }

    const catSet = new Set(cats);
    const unionHintCats = [
      ...new Set(
        cleaned.flatMap((q) =>
          q ? inferCategoriesFromQuery(q).filter((c) => catSet.has(c)) : [],
        ),
      ),
    ];
    if (unionHintCats.length > 0 && unionHintCats.length < cats.length) {
      for (const c of unionHintCats) this.pinCategory(c);
      try {
        return await Promise.all(
          cleaned.map((q, idx) =>
            q
              ? this.search(q, {
                  ...options,
                  multiQuery: idx === 0 ? options.multiQuery : false,
                })
              : Promise.resolve([]),
          ),
        );
      } finally {
        for (const c of unionHintCats) this.unpinCategory(c);
        this.evictCategoriesIfNeeded();
      }
    }

    await ensureBibMapLoaded();
    const perf = process.env.RAG_PERF_LOG === "1";
    const tStart = perf ? Date.now() : 0;

    const prepared = await Promise.all(
      cleaned.map(async (q) => {
        if (!q) return null;
        const terms = buildRagSearchTerms(q);
        const termWeights = buildRagSearchTermWeights(q);
        const queryHints = inferCategoriesFromQuery(q);
        const queryVector = await this.getEmbedding(q);
        return {
          q,
          terms,
          termWeights,
          queryHints,
          queryVector,
          hasVec: queryVector.length > 0,
          perCatTop: [] as RagChunk[][],
        };
      }),
    );

    const stream = ragStreamCategories();
    for (const cat of cats) {
      this.pinCategory(cat);
      try {
        await this.ensureCategoryLoaded(cat);
        const pool = this.categoryChunks.get(cat) || [];
        const idx = this.categoryIndexes.get(cat);
        if (pool.length === 0) continue;
        await this.ensureEmbeddingsLoaded(cat);

        for (const item of prepared) {
          if (!item) continue;
          const bm25 = idx
            ? bm25FromIndex(idx, pool, item.terms, item.termWeights)
            : new Array(pool.length).fill(0);
          applyMetadataBoost(bm25, pool, item.q, item.terms);
          const vecScores = new Array(pool.length).fill(0);
          let hasUsefulVec = false;
          if (item.hasVec) {
            const candidates = pickVectorScanTargets(pool.length, bm25, limit);
            for (const i of candidates) {
              const emb = this.getPoolEmbedding(i, cat, null);
              if (emb && emb.length === item.queryVector.length) {
                const s = cosineSimilarity(item.queryVector, emb);
                vecScores[i] = s;
                if (s > 0.01) hasUsefulVec = true;
              }
            }
          }

          let fused: number[];
          if (hasUsefulVec && item.terms.length > 0) {
            fused = rrfFromRanks(
              [ranksFromScores(bm25, true), ranksFromScores(vecScores, true)],
              [1.3, 0.7],
            );
          } else if (hasUsefulVec) {
            fused = rrfFromRanks([ranksFromScores(vecScores, true)]);
          } else {
            fused = bm25.map((s) => s);
          }
          applyCorpusPenalties(fused, pool, item.queryHints);
          const order = argsortDescending(fused).filter((i) => fused[i] > 0);
          if (order.length === 0) continue;
          const topN = Math.max(limit * 3, 30);
          item.perCatTop.push(diversifyBySource(order, pool, topN, maxPerSource));
        }
      } finally {
        this.unpinCategory(cat);
        if (stream && !this.isCategoryPinned(cat)) this.unloadCategory(cat);
        else this.evictCategoriesIfNeeded();
      }
    }

    if (perf) {
      log.warn("rag.searchBatch timing", {
        queries: cleaned.length,
        cats: cats.length,
        ms: Date.now() - tStart,
      });
    }

    return prepared.map((item) => {
      if (!item || item.perCatTop.length === 0) return [];
      const merged = rrfMergeChunkLists(item.perCatTop);
      const mergedScores = merged.map((_, i) => merged.length - i);
      const mergedOrder = maybeRestrictToPapers(
        merged.map((_, i) => i),
        merged,
        mergedScores,
        item.q,
        paperFirst,
        paperLimit,
      );
      const asPool = mergedOrder.map((i) => merged[i]);
      const order = asPool.map((_, i) => i);
      const diversified = diversifyBySource(order, asPool, limit * 2, maxPerSource);
      const catDiversified = diversifyByCategory(diversified, asPool);
      return finalizeSearchResults(catDiversified, limit, item.queryHints, item.q, item.terms);
    });
  }

  private async searchOnce(
    q: string,
    opts: {
      limit: number;
      category?: string;
      categories?: string[];
      maxPerSource: number;
      skipHintScope?: boolean;
      paperFirst?: boolean;
      paperLimit?: number;
    },
  ): Promise<RagChunk[]> {
    const { limit, category, categories, maxPerSource, skipHintScope, paperFirst, paperLimit } = opts;
    const queryHints = inferCategoriesFromQuery(q);
    const scopeCatsEarly = categories?.filter((c) => c && c !== "全部");

    if (!skipHintScope && !category && (!scopeCatsEarly || scopeCatsEarly.length === 0)) {
      const available = await this.getCategories();
      const named = categoriesMentionedInText(q, available);
      const validHints = unionSearchCategories(
        queryHints.filter((h) => available.includes(h)),
        named.filter((h) => available.includes(h)),
      );
      if (validHints.length > 0) {
        const scoped = await this.searchOnce(q, {
          limit: limit * 2,
          maxPerSource,
          categories: validHints,
          skipHintScope: true,
          paperFirst,
          paperLimit,
        });
        const minScoped = Math.max(3, Math.ceil(limit * 0.5));
        if (scoped.length >= minScoped) {
          return finalizeSearchResults(scoped, limit, validHints, q, buildRagSearchTerms(q));
        }
        const full = await this.searchOnce(q, {
          limit: limit * 2,
          maxPerSource,
          skipHintScope: true,
          paperFirst,
          paperLimit,
        });
        const merged = rrfMergeChunkLists([scoped, full]);
        return finalizeSearchResults(merged, limit, validHints, q, buildRagSearchTerms(q));
      }
    }

    return this.searchOnceCore(q, {
      limit,
      category,
      categories,
      maxPerSource,
      queryHints,
      paperFirst,
      paperLimit,
    });
  }

  private async searchOnceCore(
    q: string,
    opts: {
      limit: number;
      category?: string;
      categories?: string[];
      maxPerSource: number;
      queryHints: string[];
      paperFirst?: boolean;
      paperLimit?: number;
    },
  ): Promise<RagChunk[]> {
    const { limit, maxPerSource, queryHints, paperFirst, paperLimit } = opts;
    const category = resolveRagCategoryName(opts.category) ?? opts.category;
    const categories = opts.categories
      ?.map((c) => resolveRagCategoryName(c) ?? c)
      .filter((c) => Boolean(c));

    // 分段计时（仅 RAG_PERF_LOG=1 时输出，生产可见）
    const perf = process.env.RAG_PERF_LOG === "1";
    const tStart = perf ? Date.now() : 0;
    let tAfterLoad = 0;
    let tAfterBm25 = 0;
    let tAfterEmbed = 0;
    let tAfterVec = 0;

    await ensureBibMapLoaded();

    let pool: RagChunk[];
    let idx: InvertedIndex | undefined;
    // 向量按需取：singleCat 走 embStore.get(cat, i)；否则用 embRef 映射回 (分类,下标)
    let singleCat: string | undefined;
    let poolEmbRef: { category: string; localIndex: number }[] | null = null;

    const scopeCats = categories?.filter((c) => c && c !== "全部");
    const effectiveSingleCat =
      category && category !== "全部"
        ? category
        : scopeCats && scopeCats.length === 1
          ? scopeCats[0]
          : undefined;

    if (!effectiveSingleCat && !(scopeCats && scopeCats.length > 1)) {
      // 全库：逐分类打分再 RRF，避免 ensureAllLoaded 常驻双倍倒排索引
      return this.searchAllCategories(q, {
        limit,
        maxPerSource,
        perf,
        tStart,
        queryHints,
        paperFirst,
        paperLimit,
      });
    }

    const pinnedCats: string[] = [];
    const pinOnce = (c: string) => {
      if (!pinnedCats.includes(c)) {
        this.pinCategory(c);
        pinnedCats.push(c);
      }
    };

    try {
      if (scopeCats && scopeCats.length > 1) {
        // 多分类范围检索：在整次检索（含向量打分）结束前保持 pin，防止流式 LRU=1 提前关闭 .emb fd
        for (const c of scopeCats) pinOnce(c);
        const sub = await this.ensureSubsetLoaded(scopeCats);
        pool = sub.chunks;
        idx = sub.index;
        poolEmbRef = sub.embRef;
        for (const c of scopeCats) await this.ensureEmbeddingsLoaded(c);
        if (poolEmbRef.some((r) => r.category === EXTERNAL_ABSTRACT_CATEGORY)) {
          pinOnce(EXTERNAL_ABSTRACT_CATEGORY);
          await this.ensureEmbeddingsLoaded(EXTERNAL_ABSTRACT_CATEGORY);
        }
      } else {
        const single = effectiveSingleCat!;
        pinOnce(single);
        await this.ensureCategoryLoaded(single);
        const main = this.categoryChunks.get(single) || [];
        const mainIdx = this.categoryIndexes.get(single) || new Map();
        const base = {
          chunks: main,
          index: mainIdx,
          embRef: main.map((_, i) => ({ category: single, localIndex: i })),
        };
        const merged = await this.attachPreferredAbstracts([single], base);
        pool = merged.chunks;
        idx = merged.index;
        if (merged.chunks.length === main.length) {
          singleCat = single;
          poolEmbRef = null;
          await this.ensureEmbeddingsLoaded(single);
        } else {
          singleCat = undefined;
          poolEmbRef = merged.embRef;
          await this.ensureEmbeddingsLoaded(single);
          pinOnce(EXTERNAL_ABSTRACT_CATEGORY);
          // 外部摘要通常无向量；ensure 无害
          await this.ensureEmbeddingsLoaded(EXTERNAL_ABSTRACT_CATEGORY);
        }
      }
      if (perf) tAfterLoad = Date.now();

      if (pool.length === 0) return [];

      const terms = buildRagSearchTerms(q);
      const termWeights = buildRagSearchTermWeights(q);
      const bm25 = idx ? bm25FromIndex(idx, pool, terms, termWeights) : new Array(pool.length).fill(0);
      applyMetadataBoost(bm25, pool, q, terms);
      if (perf) tAfterBm25 = Date.now();

      const queryVector = await this.getEmbedding(q);
      const hasVec = queryVector.length > 0;
      if (perf) tAfterEmbed = Date.now();

      // 双路独立召回：内存二进制向量在 fullScanLimit 内全量扫描，与 BM25 通过 RRF 融合。
      const vecScores = new Array(pool.length).fill(0);
      let hasUsefulVec = false;
      let vecScanCount = 0;
      if (hasVec) {
        const candidates = pickVectorScanTargets(pool.length, bm25, limit);
        vecScanCount = candidates.length;
        for (const i of candidates) {
          const emb = this.getPoolEmbedding(i, singleCat, poolEmbRef);
          if (emb && emb.length === queryVector.length) {
            const s = cosineSimilarity(queryVector, emb);
            vecScores[i] = s;
            if (s > 0.01) hasUsefulVec = true;
          }
        }
      }
      if (perf) tAfterVec = Date.now();

      let fused: number[];
      if (hasUsefulVec && terms.length > 0) {
        const rankB = ranksFromScores(bm25, true);
        const rankV = ranksFromScores(vecScores, true);
        fused = rrfFromRanks([rankB, rankV], [1.3, 0.7]);
      } else if (hasUsefulVec) {
        fused = rrfFromRanks([ranksFromScores(vecScores, true)]);
      } else {
        fused = bm25.map((s) => s);
      }
      applyCorpusPenalties(fused, pool, queryHints);

      const order = argsortDescending(fused);

      if (perf) {
        log.warn("rag.search timing", {
          category: category || "全部",
          poolSize: pool.length,
          terms: terms.length,
          vecScan: vecScanCount,
          hasVec,
          ms: {
            load: tAfterLoad - tStart,
            bm25: tAfterBm25 - tAfterLoad,
            embed: tAfterEmbed - tAfterBm25,
            vec: tAfterVec - tAfterEmbed,
            rank: Date.now() - tAfterVec,
            total: Date.now() - tStart,
          },
        });
      }

      const nonZero = order.filter((i) => fused[i] > 0);
      if (nonZero.length === 0) return [];
      const narrowed = maybeRestrictToPapers(
        nonZero,
        pool,
        fused,
        q,
        paperFirst === true,
        paperLimit ?? DEFAULT_PAPER_LIMIT,
      );
      const diversified = diversifyBySource(narrowed, pool, limit * 2, maxPerSource);
      const rankedCandidates = narrowed.map((i) => pool[i]);
      const catDiversified = diversifyByCategory(diversified, rankedCandidates);
      return finalizeSearchResults(catDiversified, limit, queryHints, q, terms);
    } finally {
      for (const c of pinnedCats) this.unpinCategory(c);
      this.evictCategoriesIfNeeded();
    }
  }

  /**
   * 全库检索：逐分类加载 → 打分 →（可选）卸载，再跨分类 RRF。
   * 峰值内存约等于「最大单分类」，而非「全部分类之和」。
   */
  private async searchAllCategories(
    q: string,
    opts: {
      limit: number;
      maxPerSource: number;
      perf: boolean;
      tStart: number;
      queryHints: string[];
      paperFirst?: boolean;
      paperLimit?: number;
    },
  ): Promise<RagChunk[]> {
    const { limit, maxPerSource, perf, tStart, queryHints, paperFirst, paperLimit } = opts;
    const cats = await this.getCategories();
    if (cats.length === 0) {
      await this.ensureLoaded();
      const pool = this.chunks || [];
      if (pool.length === 0) return [];
      const terms = buildRagSearchTerms(q);
      const bm25 = new Array(pool.length).fill(0);
      // 无分类索引时退回朴素：仅 embedding 全扫意义不大，用内容子串近似
      for (let i = 0; i < pool.length; i++) {
        const text = pool[i].content.toLowerCase();
        bm25[i] = terms.reduce((s, t) => s + (text.includes(t) ? 1 : 0), 0);
      }
      const order = argsortDescending(bm25).filter((i) => bm25[i] > 0);
      if (order.length === 0) return [];
      const naive = diversifyBySource(order, pool, limit, maxPerSource);
      return finalizeSearchResults(naive, limit, queryHints, q, terms);
    }

    const terms = buildRagSearchTerms(q);
    const termWeights = buildRagSearchTermWeights(q);
    const queryVector = await this.getEmbedding(q);
    const hasVec = queryVector.length > 0;
    const perCatTop: RagChunk[][] = [];
    const stream = ragStreamCategories();
    let totalPool = 0;
    let totalVecScan = 0;

    for (const cat of cats) {
      this.pinCategory(cat);
      try {
        await this.ensureCategoryLoaded(cat);
        const pool = this.categoryChunks.get(cat) || [];
        const idx = this.categoryIndexes.get(cat);
        if (pool.length === 0) continue;
        totalPool += pool.length;
        await this.ensureEmbeddingsLoaded(cat);

        const bm25 = idx ? bm25FromIndex(idx, pool, terms, termWeights) : new Array(pool.length).fill(0);
        applyMetadataBoost(bm25, pool, q, terms);
        const vecScores = new Array(pool.length).fill(0);
        let hasUsefulVec = false;
        if (hasVec) {
          const candidates = pickVectorScanTargets(pool.length, bm25, limit);
          totalVecScan += candidates.length;
          for (const i of candidates) {
            const emb = this.getPoolEmbedding(i, cat, null);
            if (emb && emb.length === queryVector.length) {
              const s = cosineSimilarity(queryVector, emb);
              vecScores[i] = s;
              if (s > 0.01) hasUsefulVec = true;
            }
          }
        }

        let fused: number[];
        if (hasUsefulVec && terms.length > 0) {
          fused = rrfFromRanks([ranksFromScores(bm25, true), ranksFromScores(vecScores, true)], [1.3, 0.7]);
        } else if (hasUsefulVec) {
          fused = rrfFromRanks([ranksFromScores(vecScores, true)]);
        } else {
          fused = bm25.map((s) => s);
        }
        applyCorpusPenalties(fused, pool, queryHints);
        const order = argsortDescending(fused).filter((i) => fused[i] > 0);
        if (order.length === 0) continue;
        const topN = Math.max(limit * 3, 30);
        const diversified = diversifyBySource(order, pool, topN, maxPerSource);
        perCatTop.push(diversified);
      } finally {
        this.unpinCategory(cat);
        if (stream && !this.isCategoryPinned(cat)) this.unloadCategory(cat);
        else this.evictCategoriesIfNeeded();
      }
    }

    if (perf) {
      log.warn("rag.search timing", {
        category: "全部/stream",
        poolSize: totalPool,
        terms: terms.length,
        vecScan: totalVecScan,
        hasVec,
        cats: cats.length,
        ms: { total: Date.now() - tStart },
      });
    }

    if (perCatTop.length === 0) return [];
    const merged = rrfMergeChunkLists(perCatTop);
    const mergedScores = merged.map((_, i) => merged.length - i);
    const mergedOrder = maybeRestrictToPapers(
      merged.map((_, i) => i),
      merged,
      mergedScores,
      q,
      paperFirst === true,
      paperLimit ?? DEFAULT_PAPER_LIMIT,
    );
    const asPool = mergedOrder.map((i) => merged[i]);
    const order = asPool.map((_, i) => i);
    const diversified = diversifyBySource(order, asPool, limit * 2, maxPerSource);
    const catDiversified = diversifyByCategory(diversified, asPool);
    return finalizeSearchResults(catDiversified, limit, queryHints, q, terms);
  }

  /** 按页码/chunkIndex 拼接全文（异步） */
  async getFullText(fileName: string): Promise<string> {
    const baseName = path.basename(fileName.replace(/\\/g, "/"));
    const matchesSource = (source: string) => {
      const normalized = path.basename(source.replace(/\\/g, "/"));
      return normalized === baseName || source === fileName;
    };

    const cats = await this.getCategories();
    if (cats.length > 0) {
      for (const cat of cats) {
        await this.ensureCategoryLoaded(cat);
        const catChunks = this.categoryChunks.get(cat);
        if (!catChunks) continue;
        const match = catChunks.filter((c) => matchesSource(c.metadata.source));
        if (match.length > 0) {
          const sorted = match.sort((a, b) => {
            const pa = a.metadata.pageStart ?? 0;
            const pb = b.metadata.pageStart ?? 0;
            if (pa !== pb) return pa - pb;
            return (a.metadata.chunkIndex ?? 0) - (b.metadata.chunkIndex ?? 0);
          });
          return sorted.map((c) => c.content).join("\n\n");
        }
        // 未命中则释放，避免 getFullText 扫库时堆满全部分类
        if (ragStreamCategories() && !this.isCategoryPinned(cat)) this.unloadCategory(cat);
      }
      return "";
    }
    await this.ensureLoaded();
    if (!this.chunks) return "";
    const list = this.chunks
      .filter((c) => matchesSource(c.metadata.source))
      .sort((a, b) => {
        const pa = a.metadata.pageStart ?? 0;
        const pb = b.metadata.pageStart ?? 0;
        if (pa !== pb) return pa - pb;
        return (a.metadata.chunkIndex ?? 0) - (b.metadata.chunkIndex ?? 0);
      });
    return list.map((c) => c.content).join("\n\n");
  }

  /** 异步重载 */
  async reload(): Promise<void> {
    this.chunks = null;
    this.categoryChunks.clear();
    this.categoryIndexes.clear();
    this.categoryAccessOrder = [];
    this.categoryPin.clear();
    this.externalAbstractChunksCache = null;
    this.categoriesCache = null;
    this.allChunksCache = null;
    this.allIndexCache = null;
    this.allEmbRefCache = null;
    this.allLoadInFlight = null;
    this.categoryLoadInFlight.clear();
    this.subsetCache.clear();
    this.embCategoryMap.clear();
    this.embStore.clear();
    await this.ensureLoaded();
  }
}

export const localRAG = new LocalRAG();

// ── 引用格式化 ────────────────────────────────────────────────────────────

export function cleanSourceName(raw: string): string {
  return raw.replace(/\.pdf$/i, "").replace(/[_-]/g, " ").replace(/\s+/g, " ").trim();
}

function sanitizeRagBib(bib: BibEntry["bib"] | undefined | null): BibEntry["bib"] | null {
  if (!bib) return null;
  const cleaned = { ...bib };
  if (cleaned.doi) {
    const m = cleaned.doi.match(/(10\.\d{4,}\/[^\s一-鿿"<>，。、；]+)/);
    cleaned.doi = m ? m[1].replace(/[.,;]+$/, "") : cleaned.doi.trim();
  }
  if (cleaned.title) {
    let t = cleaned.title;
    t = t.replace(/https?:\/\/[^\s]+/g, "");
    t = t.replace(/收稿日期[：:][^\n。]*/g, "");
    t = t.replace(/录用日期[：:][^\n。]*/g, "");
    t = t.replace(/作者简介[：:][^\n。]*/g, "");
    t = t.replace(/基金项目[：:（(][^\n。]*/g, "");
    t = t.replace(/随着[^。]{15,}/g, "");
    t = t.replace(/[\s]+/g, " ").trim();
    cleaned.title = t.length >= 2 ? t : undefined;
  }
  if (Array.isArray(cleaned.authors)) {
    cleaned.authors = cleaned.authors.filter((a) => a && a !== "CNKI" && a !== "cnki");
    if (cleaned.authors.length === 0) cleaned.authors = undefined;
  }
  if (cleaned.firstAuthor === "CNKI" || cleaned.firstAuthor === "cnki") {
    cleaned.firstAuthor = undefined;
  }
  return cleaned;
}

export function formatRagCitation(chunk: RagChunk): string {
  const bibEntry = resolveBibEntry(chunk.metadata.source);
  const bib = sanitizeRagBib(bibEntry?.bib);
  const docType = chunk.metadata.documentType || bibEntry?.documentType;
  const gbTag = bibEntry?.gbTag;
  const p = chunk.metadata.pageStart;
  const pageEnd = chunk.metadata.pageEnd;
  const pageStr = p != null
    ? ` | p. ${p}${pageEnd != null && pageEnd !== p ? `-${pageEnd}` : ""}`
    : "";

  if (docType === "patent") {
    if (bib?.patentNumber) {
      const inventor = bib.inventors?.[0] || bib.applicant || "";
      return `[P] 专利 ${bib.patentNumber}${inventor ? ` | ${inventor} 等` : ""}${bib.publicationDate ? ` (${bib.publicationDate})` : ""}`;
    }
    return `[P] 专利: ${cleanSourceName(chunk.metadata.source)}`;
  }

  if (docType === "book") {
    if (bib?.firstAuthor || bib?.title) {
      const author = bib.firstAuthor || "佚名";
      const year = bib.year ? ` (${bib.year})` : "";
      const title = bib.title ? ` ${bib.title}` : "";
      const pub = bib.publisher ? ` | ${bib.publisher}` : "";
      return `[M] ${author}${year}${title}${pub}${pageStr}`;
    }
    return `[M] ${cleanSourceName(chunk.metadata.source)}${pageStr}`;
  }

  if (bib?.firstAuthor || bib?.year || bib?.journal || bib?.doi) {
    const tag = gbTag ? `[${gbTag}] ` : "";
    const author = bib.firstAuthor
      ? `${bib.firstAuthor}${bib.authors && bib.authors.length > 1 ? " 等" : ""}`
      : "";
    const year = bib.year ? ` (${bib.year})` : "";
    const journal = bib.journal ? ` | ${bib.journal}` : "";
    const doi = bib.doi ? ` | DOI: ${bib.doi}` : "";
    const title = bib.title ? ` ${bib.title}` : "";
    return `${tag}${author}${year}${title}${journal}${doi}${pageStr}`.trim();
  }

  const src = cleanSourceName(chunk.metadata.source);
  const parsed = parseLabPdfFilename(chunk.metadata.source);
  if (parsed) {
    return `[J] ${parsed.author} (${parsed.year}) ${parsed.title}${pageStr}`;
  }
  if (p != null && pageEnd != null && pageEnd !== p) return `${src} (pp. ${p}-${pageEnd})`;
  if (p != null) return `${src} (p. ${p})`;
  return src;
}
