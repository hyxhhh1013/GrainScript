import type {
  AgentKeyFinding,
  AgentPlan,
  AgentSSEEvent,
  AgentSummary,
  AgentToolResult,
} from "@/contracts/agent";

export type { AgentKeyFinding, AgentPlan, AgentSSEEvent, AgentSummary, AgentToolResult };

export type ToolSafety = "read" | "write" | "destructive";

export type ToolDomain =
  | "project"
  | "literature"
  | "writing"
  | "figure"
  | "review"
  | "memory";

/** 声明式工具元数据（单一事实源，派生并行/只读/进展/领域裁剪等集合） */
export interface ToolMeta {
  domain: ToolDomain;
  /** 纯读、无确认、无 checkpoint/记忆副作用，可与同类乱序并行 */
  parallelSafe?: boolean;
  /** 成功调用不算「本轮做出了交付物」（供反馈与评测判定） */
  countsAsReadOnly?: boolean;
  /** 取上下文只读工具，连续调用不计入 antispam 空转 */
  contextRead?: boolean;
  /** 可能推进项目状态的工具（成功后刷新指纹） */
  countsAsProgress?: boolean;
  /** 成功即算进展、但 sectionFills/refs 指纹可能捕不到的工具 */
  fingerprintBlind?: boolean;
  /** 重型作图工具（schema 较长；非图表/数据轮次可按需裁剪） */
  heavyFigureSchema?: boolean;
}

export interface ToolParameterSchema {
  type: string;
  description: string;
  enum?: string[];
  items?: { type: string };
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, ToolParameterSchema>;
    required: string[];
  };
  execute: (params: Record<string, unknown>, ctx: AgentContext) => Promise<AgentToolResult>;
  safety: ToolSafety;
  requiresConfirmation?: boolean;
  meta?: ToolMeta;
}

export interface AgentContext {
  userId: string;
  /** 当前会话 id（会话级附件归属校验用） */
  sessionId?: string;
  projectId?: string;
  directionSlug?: string;
  signal: AbortSignal;
  /** 运行前注入的项目简报（标题/阶段/空白章节等） */
  projectBriefing?: string;
  /** 运行前加载的项目快照（阶段门禁用） */
  projectSnapshot?: import("@/lib/agent/project-loader").AgentProjectSnapshot | null;
  /** 项目已被本会话写工具变更：下一次 refreshAgentProjectContext 必须重载（防同轮复用陈旧快照） */
  projectDirty?: boolean;
  /** 本会话工作记忆（主张/决策/待办） */
  workMemory?: import("@/lib/agent/session/work-memory").AgentWorkMemory | null;
  /** 工具执行期间可选的实时事件通道（write_section 进度透传用；未接图循环时缺省为 undefined） */
  emitLiveEvent?: (event: AgentSSEEvent) => void;
  /** 当前 write_section 断点（内存；与会话快照 activeWrite 同步） */
  activeWrite?: import("@/contracts/agent-session").AgentActiveWrite | null;
  /**
   * 将 activeWrite 落盘到会话快照（由 run-graph 注入；节流由调用方控制）。
   * 传 null 表示清除断点。
   */
  patchActiveWrite?: (
    activeWrite: import("@/contracts/agent-session").AgentActiveWrite | null,
  ) => Promise<void>;
  /** 当前用户目标（claim grounding 收口判定等） */
  goal?: string;
  /** 本轮已分类意图（跟聊继承后的 kind） */
  intentKind?: import("@/contracts/agent-intent").IntentKind | null;
  /** 本轮阶段（不进会话快照）。每轮开始和项目刷新后重算 */
  phaseState?: import("@/contracts/agent-phase").AgentPhaseState;
  /** 后台 AGENT_PHASE_MODE。缺省当 off，不拦工具 */
  phaseMode?: import("@/lib/agent/core/phase-flags").AgentPhaseMode;
  /** 后台 AGENT_PHASE_CARD。缺省 false：催促仍写入 messages */
  phaseCardEnabled?: boolean;
  /** 本轮催促（状态卡用；与图状态 turnSignals 同步） */
  turnSignals?: import("@/contracts/agent-session").AgentTurnSignal[];
  /** 本轮【本轮任务】正文（状态卡用；开卡时不写入 messages） */
  lastTurnTaskText?: string;
  /** 本会话已精读文献（目录选题后的 read_reference / 全文） */
  readingPack?: import("@/lib/agent/reading-pack").ReadingPackEntry[];
  budget: {
    maxIterations: number;
    currentIteration: number;
    maxToolCalls: number;
    toolCallCount: number;
  };
  /** 外部中断时停下本轮。createAgentContext 会接到 signal 上。 */
  stop?: () => void;
  /** 测试/回放注入；未设则走 defaultToolLlmPort */
  llm?: import("@/lib/agent/core/llm-port").ToolLlmPort;
  /** 本轮决策卡结果（digest 用，不进图状态） */
  lastTurnDecision?: {
    action: string;
    source: "llm" | "fallback";
    ms: number;
  };
  /** 最近一次真正发给模型的 messages（compact 之后；digest.taskCards 用） */
  lastLlmMessages?: LLMMessage[];
  /** 本轮结束时写入的 digest（无 sessionId 时也有，供回放读） */
  lastTurnDigest?: import("@/contracts/agent-session").AgentTurnDigest;
}

export interface AgentLoopOptions {
  goal: string;
  context: AgentContext;
  tools: ToolDefinition[];
  /** 已有会话：续跑或边跑边落盘 */
  sessionId?: string;
  /** 从快照恢复的初始图状态 */
  resumeState?: Partial<import("@/lib/agent/langgraph/state").AgentGraphStateType>;
  /** 同一会话跟聊（completed 后带新 goal），非断点 resume */
  followUp?: boolean;
  /** S2：检查点决策（续跑时注入） */
  checkpointDecision?: import("@/contracts/agent").AgentCheckpointDecision;
  /** 决策对应的检查点种类（来自中断快照） */
  pendingCheckpointKind?: import("@/contracts/agent").AgentCheckpointKind;
  /** 写工具确认决策 */
  confirmDecision?: {
    tool: string;
    params: Record<string, unknown>;
    approved: boolean;
    /** import_reference 确认卡勾选的候选项索引（0 起，指向 params.importItems） */
    selectedIndices?: number[];
  };
  /** 附件清单（首条 user 消息注入用；非 resume 时生效） */
  attachmentManifest?: string;
  /** 本会话附件 id（快照持久化用） */
  attachmentIds?: string[];
  /** 回放/测试注入的 LLM 端口；写入 context.llm */
  llm?: import("@/lib/agent/core/llm-port").ToolLlmPort;
}

export interface LLMMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: import("@/lib/ai").AIToolCall[];
  tool_call_id?: string;
  name?: string;
  /** DeepSeek thinking 回传字段；合成历史通常没有，见 `buildChatCompletionsBody` */
  reasoning_content?: string;
}

export interface ParsedToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** 上游模型原始 arguments JSON 字符串，用于原样写回 assistant.tool_calls 历史 */
  rawArgs?: string;
  /** 原生/流式工具参数 JSON 解析失败时的错误详情，供工具节点原样回传给模型自修复 */
  parseError?: string;
}

/** 一次工具执行的结构化结果（供完成度判断，替代解析 toolSummaries 字符串） */
export interface ToolObservation {
  tool: string;
  success: boolean;
  error?: string | null;
  /** 工具 execute 返回的 data（如 import_reference.imported、write_section.persisted） */
  data?: unknown;
}

export interface LLMWithToolsResponse {
  content: string | null;
  toolCalls: ParsedToolCall[];
  finishReason: "stop" | "tool_calls" | "length" | "unknown";
}
