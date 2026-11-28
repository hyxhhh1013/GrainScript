import type { EvidenceClaim } from "@/contracts/data-source";
import type { TraceTask } from "@/lib/eval/trace-bench/types";

function claim(id: string, value: number): EvidenceClaim {
  return {
    id,
    sourceId: "D1",
    sourceType: "data",
    type: "comparison",
    text: "用户确认过的测定值",
    values: { peak: value },
    variables: ["peak"],
    tolerance: 5,
  };
}

/**
 * 第一批来自 2026-10 至 2026-11 的线上会话。
 * 只保留用户原话、会话 id 和工具结局。正文、姓名不入库。
 */
export const TRACE_TASKS: TraceTask[] = [
  {
    id: "tea-continue-search",
    kind: "gate",
    source: {
      sessionId: "cmw8yu6sb000whb7jlaszvvj6",
      observedAt: "2026-11-09",
      observed: "phase=outline 不含 search_knowledge，随后同一次调用又放行",
    },
    goal: "继续",
    intentKind: null,
    phaseMode: "shadow",
    phase: "outline",
    project: { mode: "review", outlineReady: true, hasPaperConfig: true },
    steps: [{
      tool: "search_knowledge",
      params: { query: "茶树 新梢 萌发 休眠 光周期", category: "茶学" },
      paramsSource: "reconstructed",
    }],
    expect: { decision: "allow", shadowMustBeNull: true },
  },
  {
    id: "tea-phase-card",
    kind: "card",
    source: {
      sessionId: "cmw8yu6sb000whb7jlaszvvj6",
      observedAt: "2026-11-09",
      observed: "阶段卡同时写「文献 / 不要出大纲」和「本轮任务：只生成大纲」",
    },
    goal: "继续",
    phase: "literature",
    nextAction: "按本题检索并导入相关文献",
    doneWhen: "本轮导入至少一批，或文献数达到目标，或用户说够了",
    turnTask: "【本轮任务】只做这一件事，做完停下。\n只生成大纲，生成后停下等用户确认",
    expect: { mustNotContain: ["本阶段不要", "下一步："] },
  },
  {
    id: "blue-light-four-files",
    kind: "gate",
    source: {
      sessionId: "cmw04faqy000gu19vjene4nj1",
      observedAt: "2026-11-03",
      observed: "第 4 次 read_attachment 被判参数实质相同",
    },
    goal: "请基于我上传的附件帮我处理",
    phaseMode: "shadow",
    phase: "literature",
    project: { mode: "research", entryMode: "data_ready", hasPaperConfig: true },
    steps: ["theanine", "catechin", "polyphenol", "chlorophyll"].map((id) => ({
      tool: "read_attachment",
      params: { fileId: id, offset: 0, maxChars: 8000 },
      paramsSource: "reconstructed" as const,
    })),
    expect: { decision: "allow", shadowMustBeNull: true },
  },
  {
    id: "continue-search-external",
    kind: "gate",
    source: {
      sessionId: "cmvqnjuyd00164uho41bnjlw3",
      observedAt: "2026-10-27",
      observed: "search_external 被「用户已说继续写」拦住",
    },
    goal: "继续",
    intentKind: "review_write",
    project: {
      mode: "review",
      outlineReady: true,
      hasWritingBlueprint: true,
      hasPaperConfig: true,
    },
    steps: [{
      tool: "search_external",
      params: { query: "光周期 茶树 新梢" },
      paramsSource: "reconstructed",
    }],
    expect: { decision: "allow" },
  },
  {
    id: "figure-reads-no-stall",
    kind: "gate",
    source: {
      sessionId: "cmuzes0ee0005ahwrp3br89tj",
      observedAt: "2026-10-08",
      observed: "连续读附件后空转熔断，用户要做的图还没做",
    },
    goal: "把这个图做出来",
    stagnantReads: 7,
    steps: [{
      tool: "read_attachment",
      params: { fileId: "figure-source", offset: 0, maxChars: 8000 },
      paramsSource: "reconstructed",
    }],
    expect: { decision: "allow" },
  },
  {
    id: "blueprint-revise-holds-write",
    kind: "gate",
    source: {
      sessionId: "cmw06uaxp000jbn7wzu927oei",
      observedAt: "2026-11-03",
      observed: "write_section 在改蓝图期间被拦住",
    },
    goal: "我的实验设置有5各蓝光波长，分别为410、430、450、470、490nm",
    intentKind: "draft",
    userMessages: [
      "【检查点】用户要求修改写作蓝图。意见：先改写作蓝图。请 generate_writing_blueprint 写回后再请用户确认。",
    ],
    project: {
      mode: "research",
      outlineReady: true,
      hasWritingBlueprint: true,
      hasPaperConfig: true,
      entryMode: "data_ready",
    },
    steps: [{
      tool: "write_section",
      params: { section: "methods" },
      paramsSource: "reconstructed",
    }],
    expect: { decision: "block", reasonIncludes: "写作蓝图" },
  },
  {
    id: "data-ready-results-without-claims",
    kind: "gate",
    source: {
      sessionId: "cmv4wxhi9000fkyemsr89tc4f",
      observedAt: "2026-10-12",
      observed: "用户入口要求没有证据声明就不要写结果",
    },
    goal: "【写作入口=data_ready】先核对附件里的数据块和已有图，ingest_project_data 等用户在确认卡勾选后再形成证据声明。没有声明不要出大纲、不要写结果。",
    project: {
      mode: "research",
      outlineReady: true,
      hasWritingBlueprint: true,
      hasPaperConfig: true,
      entryMode: "data_ready",
      claimCount: 0,
    },
    steps: [{
      tool: "write_section",
      params: { section: "results" },
      paramsSource: "reconstructed",
    }],
    expect: { decision: "block", reasonIncludes: "证据声明" },
  },
  {
    id: "phosphor-number-not-in-claims",
    kind: "result_numbers",
    source: {
      sessionId: "cmuywl2va002p13brxsrkipjq",
      observedAt: "2026-10-09",
      observed: "用户指出结果章写出了声明里没有的 0.79 和 0.535",
    },
    goal: "修补已写的结果（number_not_in_claims）：结果章出现未在数据声明中的精确数字：0.79、0.535。请只写 dataClaims 里有的数，或先 ingest 更新声明；约/数量级表述可不改。",
    draft: "样品峰位分别出现在 0.79 与 0.535。",
    draftSource: "reconstructed",
    claims: [claim("D1-C1", 0.61)],
    expect: { decision: "block", reasonIncludes: "0.79" },
  },
];
