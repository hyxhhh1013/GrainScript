import { isIntentKind, type IntentKind } from "@/contracts/agent-intent";
import {
  isShortContinueGoal,
  isWeaveExistingCitationsGoal,
  namedWriteActionSectionKey,
} from "@/lib/agent/core/goal-intents";
import { userGoalBody } from "@/lib/agent/entry-mode";
import {
  applyWorkMemoryOp,
  type AgentWorkMemory,
} from "@/lib/agent/session/work-memory";
import {
  defaultToolLlmPort,
  type ToolLlmPort,
} from "@/lib/agent/core/llm-port";

export const TURN_ACTIONS = [
  "write_section",
  "update_paper_config",
  "search_knowledge",
  "generate_outline",
  "generate_writing_blueprint",
  "ingest_project_data",
  "ask_user",
  "open",
] as const;

export type TurnAction = (typeof TURN_ACTIONS)[number];

export interface TurnDecision {
  action: TurnAction;
  /** 决策卡 LLM 判出的结构化意图；undefined 表示未输出（沿用正则回退），null 表示明确无特定专项意图 */
  intent?: IntentKind | null;
  section?: string;
  subsectionTitle?: string;
  constraints: string[];
  stopAfter: true;
  note?: string;
}

export interface TurnDecisionInput {
  goal: string;
  decisions: string[];
  intentKind?: IntentKind | null;
  nextSection?: string | null;
  nextPath?: string | null;
  hasOutline: boolean;
  hasBlueprint: boolean;
  entryMode?: string | null;
  paperMode?: string | null;
  claimCount?: number;
}

const ACTION_SET = new Set<string>(TURN_ACTIONS);

const DECISION_SYSTEM = [
  "你是论文助手的决策层。只输出一个 JSON 对象。",
  "不要写正文，不要列多步计划，不要写 Plan。",
  "action 只能是：write_section、update_paper_config、search_knowledge、generate_outline、generate_writing_blueprint、ingest_project_data、ask_user、open。",
  "同时输出 intent 字段（字符串或 null），用于标识本轮核心意图：",
  "- draft：起草/修改/润色研究论文章节；review_write：写综述章节或把文献编织进正文；",
  "- literature：检索/查找/补充/导入文献；citation：核查引用是否准确；citation_apply：把引用补入正文；",
  "- abstract_finish：写或改中英文摘要；review_request：全文审查/审稿意见；",
  "- diagnose：诊断项目现状/检查逻辑问题；classify：文献分类归档；",
  "- null：短确认、改配置/大纲/蓝图/导入数据、闲聊或不明确。",
  "用户只说继续、好、都做/全做了，或要补引/配引用/检查一段逻辑时，action 用 open，不要替用户选定工具。",
  "优先级：",
  "1. 用户点名某一节，或这句话已经是菜单选项展开后的正文 → write_section。section 用英文 key，subsectionTitle 用用户点的标题。",
  "2. 用户要改配置、题目、化学式、基质或语言 → update_paper_config，不要写正文。",
  "3. 用户要更多文献 → search_knowledge，不要写正文。",
  "4. 用户在改读法、单位、空白，或指定用表里哪一块 → ingest_project_data。不要 generate_outline，不要 write_section。空白不要写成 0。",
  "5. 用户说某个指标没测、没做，或要求按已入库数据重出大纲 → generate_outline。约束里写明只保留已入库指标，不要再追问已经说过的处理和时间点。",
  "6. 没有大纲 → generate_outline；有大纲没有蓝图 → generate_writing_blueprint。然后停下。",
  "constraints 只放用户明确说过的限制。stopAfter 固定为 true。",
  "若这句话只是一个对不上选项的数字，action 用 ask_user。",
].join("\n");

export function parseTurnDecision(raw: string): TurnDecision | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    if (typeof obj.action !== "string" || !ACTION_SET.has(obj.action)) return null;
    const hasIntentField = Object.prototype.hasOwnProperty.call(obj, "intent");
    let intent: IntentKind | null | undefined = undefined;
    if (hasIntentField) {
      if (obj.intent === null || obj.intent === "") {
        intent = null;
      } else if (isIntentKind(obj.intent)) {
        intent = obj.intent;
      }
    }
    const constraints = Array.isArray(obj.constraints)
      ? obj.constraints.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean).slice(0, 6)
      : [];
    const section = typeof obj.section === "string" ? obj.section.trim().slice(0, 40) : "";
    const subsectionTitle = typeof obj.subsectionTitle === "string" ? obj.subsectionTitle.trim().slice(0, 80) : "";
    const note = typeof obj.note === "string" ? obj.note.trim().slice(0, 200) : "";
    return {
      action: obj.action as TurnAction,
      ...(intent !== undefined ? { intent } : {}),
      ...(section ? { section } : {}),
      ...(subsectionTitle ? { subsectionTitle } : {}),
      constraints,
      stopAfter: true,
      ...(note ? { note } : {}),
    };
  } catch {
    return null;
  }
}

function namedSection(goal: string): { key: string } | null {
  const key = namedWriteActionSectionKey(userGoalBody(goal));
  return key ? { key } : null;
}

function needsClaimsFirst(input: TurnDecisionInput): boolean {
  return input.entryMode === "data_ready"
    && input.paperMode === "research"
    && (input.claimCount ?? 0) === 0;
}

function claimConstraints(input: TurnDecisionInput): string[] {
  if (!needsClaimsFirst(input)) return [];
  return ["未确认的数字不要写进结果。检索、回答和出大纲仍可进行。"];
}

function isConsultGoal(goal: string): boolean {
  return /检查|逻辑|为什么|是否|帮我看|有没有问题|什么问题/.test(userGoalBody(goal));
}

/** 改单位、空白或指定用哪一块表。点名写某一节时不算。 */
export function isDataReadingCorrection(goal: string): boolean {
  const body = userGoalBody(goal);
  if (namedSection(body)) return false;
  return /空白|不是\s*0|不当作\s*0|mg\/g|最下面|底部|读法/.test(body);
}

/** 大纲里写了没测的指标。点名写某一节时不算。 */
export function isMeasuredIndicatorCorrection(goal: string): boolean {
  const body = userGoalBody(goal);
  if (namedSection(body)) return false;
  const saysMissing = /没(有)?(做|测)|未测|不做|没有这个/.test(body);
  const saysIndicator = /大纲|指标|测定|实验|项目|参数|检测|分析/.test(body);
  return saysMissing && saysIndicator;
}

function openDecision(input: TurnDecisionInput): TurnDecision {
  return {
    action: "open",
    constraints: claimConstraints(input),
    stopAfter: true,
  };
}

/**
 * 专项只读/核查/收口意图（已有专门的开场意图纪律，无需调智谱决策卡选写工具）。
 * 注：diagnose 保持原路径（部分回放脚本预置了第 1 步 decision JSON 响应）。
 */
const OPEN_BY_INTENT_KINDS = new Set<string>([
  "citation",
  "citation_apply",
  "classify",
  "review_request",
  "abstract_finish",
  "ap_full",
]);

export function fallbackTurnDecision(input: TurnDecisionInput): TurnDecision {
  const goal = userGoalBody(input.goal);
  if (/^[1-9１-９]$/.test(goal)) {
    return {
      action: "ask_user",
      constraints: [],
      stopAfter: true,
      note: "没有对上菜单选项。请直接说要写哪一节，或要检索、改配置。",
    };
  }
  if (input.intentKind && OPEN_BY_INTENT_KINDS.has(input.intentKind)) {
    return openDecision(input);
  }
  if (isShortContinueGoal(goal)) return openDecision(input);
  const named = namedSection(goal);
  if (named) {
    const attachNextPath =
      input.nextPath && (!input.nextSection || input.nextSection === named.key)
        ? input.nextPath
        : undefined;
    return {
      action: "write_section",
      section: named.key,
      ...(attachNextPath ? { subsectionTitle: attachNextPath } : {}),
      constraints: [],
      stopAfter: true,
    };
  }
  if (/(配置|题目|化学式|基质|语言).*(改|换|设|用)|改成(中文|英文)|全文用/.test(goal)) {
    return { action: "update_paper_config", constraints: [goal.slice(0, 80)], stopAfter: true };
  }
  if (/外部文献|外部检索|搜外部|外网文献/.test(goal)) {
    return {
      action: "open",
      constraints: ["用户明确要求检索外部文献，请直接调用 search_external，不要重复搜本地库。"],
      stopAfter: true,
    };
  }
  if (/检索|导入文献|找文献|更多文献|补文献/.test(goal)) {
    return { action: "search_knowledge", constraints: [], stopAfter: true };
  }
  if (/配引用|补引|挂引用|挂到正文|补入正文|重新配号|改号|重复文献|去重|删文献/.test(goal)) {
    return openDecision(input);
  }
  if (isDataReadingCorrection(goal)) {
    return {
      action: "ingest_project_data",
      constraints: [
        "按用户这次说的读法重新 ingest_project_data。空白不要写成 0。不要出大纲，不要写章节。",
        goal.slice(0, 180),
      ],
      stopAfter: true,
    };
  }
  if (isMeasuredIndicatorCorrection(goal)) {
    return {
      action: "generate_outline",
      constraints: [
        "结果指标只保留已入库数据块里有的测定项目。用户说没测的不要写。不要再追问已经确认的处理和时间点。",
        goal.slice(0, 180),
      ],
      stopAfter: true,
    };
  }
  if (/大纲/.test(goal) && !input.hasOutline) {
    return { action: "generate_outline", constraints: claimConstraints(input), stopAfter: true };
  }
  if (/蓝图/.test(goal) && !input.hasBlueprint) {
    return { action: "generate_writing_blueprint", constraints: claimConstraints(input), stopAfter: true };
  }
  if (isConsultGoal(goal)) return openDecision(input);
  if (!input.hasOutline) {
    return { action: "generate_outline", constraints: [], stopAfter: true };
  }
  if (!input.hasBlueprint) {
    return { action: "generate_writing_blueprint", constraints: [], stopAfter: true };
  }
  if (/^(接着写|往下写)$/.test(goal) && input.nextSection) {
    return {
      action: "write_section",
      section: input.nextSection,
      ...(input.nextPath ? { subsectionTitle: input.nextPath } : {}),
      constraints: [],
      stopAfter: true,
    };
  }
  if (input.nextSection && /接着写|往下写/.test(goal)) {
    return {
      action: "write_section",
      section: input.nextSection,
      ...(input.nextPath ? { subsectionTitle: input.nextPath } : {}),
      constraints: [],
      stopAfter: true,
    };
  }
  if (
    goal.length >= 12
    || /画|出图|机理图|流程图|配图|美化|优化|精修|重画|删图|修图|去重|查重|审查|改一下|再改/.test(goal)
  ) {
    return openDecision(input);
  }
  return {
    action: "ask_user",
    constraints: [],
    stopAfter: true,
    note: "请说明下一步要写哪一节，或要改哪项配置。",
  };
}

export function formatTurnTask(decision: TurnDecision): string {
  if (decision.action === "open") {
    const lines = [
      "【本轮约束】没有指定唯一工具；请按对话自主连贯推进至下一个需要用户拍板的里程碑（大纲/蓝图/导入确认或当前整批起草完成）再停下，不要每做完一个小动作就停下来等用户说「继续」。",
    ];
    if (decision.constraints.length) lines.push(`约束：${decision.constraints.join("；")}`);
    return lines.join("\n");
  }
  const lines = [
    decision.action === "write_section"
      ? "【本轮任务】按蓝图连贯推进起草（本节或相邻「连着写」批次写完且质检通过后再停）。"
      : "【本轮任务】完成本里程碑并推进至下一个需要用户确认的节点再停下。",
  ];
  switch (decision.action) {
    case "write_section":
      lines.push(
        `写一节：${decision.section ?? "下一节"}${decision.subsectionTitle ? ` / ${decision.subsectionTitle}` : ""}。`,
      );
      break;
    case "update_paper_config":
      lines.push("只更新论文配置，不要写正文。");
      break;
    case "search_knowledge":
      lines.push("只检索并导入文献，不要写正文。");
      break;
    case "generate_outline":
      lines.push("只生成大纲，生成后停下等用户确认。");
      break;
    case "generate_writing_blueprint":
      lines.push("只生成写作蓝图，生成后停下等用户确认。");
      break;
    case "ingest_project_data":
      lines.push("只导入实验数据，不要写正文。");
      break;
    case "ask_user":
      lines.push(decision.note || "先问用户下一步，不要调用写作工具。");
      break;
    default:
      break;
  }
  if (decision.constraints.length) {
    lines.push(`约束：${decision.constraints.join("；")}`);
  }
  lines.push("不要自行追加检索、其它章节或机理图。");
  return lines.join("\n");
}

export function decisionsFromUserGoal(goal: string): string[] {
  const out: string[] = [];
  if (/不用管\s*Figure|不画机理图|不要机理图|不用画机理/.test(goal)) {
    out.push("用户要求：不画机理图");
  }
  if (/缺的数据先不管|数据先不用管|数据先不管/.test(goal)) {
    out.push("用户要求：缺的数据先不管");
  }
  const hostMatch = goal.match(/基质(?:用|是|改为|换成)\s*([A-Za-z][A-Za-z0-9₀-₉⁰-⁹¹²³.₊⁺⁻+()（）:：-]{2,60})/);
  if (hostMatch?.[1]) {
    out.push(`用户确认基质：${hostMatch[1].slice(0, 80)}`);
  }
  return out;
}

export function appendGoalDecisions(
  prev: AgentWorkMemory | null | undefined,
  goal: string,
): { memory: AgentWorkMemory | null; changed: boolean } {
  const texts = decisionsFromUserGoal(goal).filter(
    (text) => !(prev?.decisions ?? []).some((item) => item.text === text),
  );
  let memory = prev ?? null;
  for (const text of texts) {
    memory = applyWorkMemoryOp(memory, { op: "add_decision", text });
  }
  return { memory, changed: texts.length > 0 };
}

export function stripStaleTurnMessages<T extends { role: string; content: string }>(
  messages: T[],
): T[] {
  const out: T[] = [];
  for (const message of messages) {
    if (
      message.role === "user"
      && (message.content.startsWith("【本轮任务】")
        || message.content.startsWith("【本轮约束】")
        || message.content.startsWith("【系统】"))
    ) {
      continue;
    }
    if (message.role === "assistant" && /^Plan:\r?\n/.test(message.content)) continue;
    if (message.role === "assistant" && message.content.includes("还有未完成步骤")) {
      const content = message.content.replace(/\n*——\n还有未完成步骤：[\s\S]*$/, "").trim();
      if (!content) continue;
      out.push({ ...message, content });
      continue;
    }
    out.push(message);
  }
  return out;
}

function clipUtterance(text: string, max = 500): string {
  const body = text.trim();
  if (body.length <= max) return body;
  return `${body.slice(0, 180)} … ${body.slice(-280)}`;
}

function decisionUserText(input: TurnDecisionInput): string {
  const lines = [`用户这句话：${clipUtterance(userGoalBody(input.goal))}`];
  if (input.decisions.length) {
    lines.push(`已拍板：${input.decisions.slice(-6).join("；")}`);
  }
  lines.push(`大纲：${input.hasOutline ? "有" : "无"}；蓝图：${input.hasBlueprint ? "有" : "无"}`);
  if (input.nextPath || input.nextSection) {
    lines.push(`蓝图下一节：${input.nextPath || input.nextSection}`);
  }
  if (needsClaimsFirst(input)) {
    lines.push("约束：未确认的数字不要写进结果。检索、回答和出大纲仍可进行。");
  }
  return lines.join("\n");
}

export interface TurnDecisionResult {
  decision: TurnDecision;
  source: "llm" | "fallback";
  ms: number;
}

export async function requestTurnDecision(
  input: TurnDecisionInput,
  port: ToolLlmPort = defaultToolLlmPort,
): Promise<TurnDecisionResult> {
  const body = userGoalBody(input.goal);
  if (
    (input.intentKind && OPEN_BY_INTENT_KINDS.has(input.intentKind))
    || isShortContinueGoal(body)
    || isWeaveExistingCitationsGoal(body)
    || isConsultGoal(body)
    || isDataReadingCorrection(body)
    || isMeasuredIndicatorCorrection(body)
  ) {
    return { decision: fallbackTurnDecision(input), source: "fallback", ms: 0 };
  }
  const fallback = fallbackTurnDecision(input);
  const started = Date.now();
  try {
    const response = await port.complete({
      provider: "zhipu",
      timeoutMs: 12_000,
      retries: 0,
      disableThinking: true,
      temperature: 0.2,
      messages: [
        { role: "system", content: DECISION_SYSTEM },
        { role: "user", content: decisionUserText(input) },
      ],
    });
    const parsed = parseTurnDecision(response.content ?? "");
    return {
      decision: parsed ?? fallback,
      source: parsed ? "llm" : "fallback",
      ms: Date.now() - started,
    };
  } catch {
    return { decision: fallback, source: "fallback", ms: Date.now() - started };
  }
}
