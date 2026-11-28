import type { LLMMessage } from "@/lib/agent/types";

/** 保留最近全量的消息数（其余早期轮次压缩） */
export const MAX_FULL_MESSAGES = 24;
/** 超过此消息数才压缩（避免频繁触发） */
export const MIN_COMPACT_MESSAGES = 32;
/** 旧 assistant 思考保留的最大字符（截断保住推理 gist） */
const OLD_THOUGHT_CAP = 120;
/** 整个输入（含 system）的 token 预算：超了即使条数不足也压缩 */
export const MAX_CONTEXT_TOKENS = 24_000;
/** keep 窗口内单条工具观察允许的最大 token，超长证据降级为摘要+片段 */
const MAX_KEEP_SINGLE_TOKENS = 1_500;
/** 降级时保留的证据片段长度（摘要行之后） */
const KEEP_DEGRADE_EVIDENCE_CHARS = 600;
/** write 工具名：最近一条对应观察不降级（agent 正在写/改的章节需见完整正文）；`):` 锚定避免误配 *_v2 等 */
const WRITE_OBS_PREFIXES = ["write_section", "refine_content", "write_bilingual_abstract"];

/**
 * 粗略 token 估算：CJK 每字符 ≈1 token，其余每 4 字符 ≈1 token。
 * 只用于触发/降级判断，不需要精确——量级正确即可。
 */
export function estimateTokens(text: string): number {
  const cjk = (text.match(/[一-鿿぀-ヿ가-힯]/g) ?? []).length;
  return cjk + Math.ceil((text.length - cjk) / 4);
}

/** 从工具观察消息里提取摘要行（[tool] summary），丢弃冗长证据 */
function extractToolSummary(content: string): string | null {
  for (const line of content.split("\n")) {
    const t = line.trim();
    if (/^\[[a-z_]+\]/.test(t) && !t.includes("【证据摘录】")) {
      return t.length > 160 ? `${t.slice(0, 160)}…` : t;
    }
  }
  return null;
}

/** 判断一条消息是否为工具观察（兼容标准 role="tool" 与历史 role="user" 快照） */
function isToolObservationMessage(m: LLMMessage): boolean {
  return m.role === "tool" || (m.role === "user" && m.content.startsWith("Tool result"));
}

/** 判断一条工具观察是否属于最近写正文工具 */
function isWriteToolObservation(m: LLMMessage): boolean {
  if (m.role === "tool" && m.name && WRITE_OBS_PREFIXES.includes(m.name)) return true;
  return WRITE_OBS_PREFIXES.some((p) => m.content.startsWith(`Tool result (${p}):`));
}

/** 估算单条消息的 token（含 assistant.tool_calls 参数） */
function estimateMessageTokens(m: LLMMessage): number {
  let total = estimateTokens(m.content);
  if (m.tool_calls?.length) {
    for (const tc of m.tool_calls) {
      total += estimateTokens(tc.function.name) + estimateTokens(tc.function.arguments);
    }
  }
  return total;
}

/** 折叠连续纯文本 assistant 思考（不合并带 tool_calls 的 assistant），保持角色大体交替 */
function mergeConsecutiveAssistant(msgs: LLMMessage[]): LLMMessage[] {
  const out: LLMMessage[] = [];
  for (const m of msgs) {
    const last = out[out.length - 1];
    if (
      last
      && last.role === "assistant"
      && m.role === "assistant"
      && !last.tool_calls?.length
      && !m.tool_calls?.length
    ) {
      last.content = `${last.content}\n\n${m.content}`;
    } else {
      out.push({ ...m });
    }
  }
  return out;
}

/**
 * 保证发给上游 LLM 的消息严格符合 OpenAI / DeepSeek / Zhipu `tool_calls` + `tool` 协议：
 * 1. 每个 `assistant(tool_calls)` 后必须紧跟其所有 `tool_call_id` 对应的 `role: "tool"` 响应；
 *    夹在中间的 `user` 引导/确认消息会被挪到该组 `tool` 响应之后。
 * 2. 若 batch 中途因确认/检查点/预算暂停导致部分 `tool_call_id` 缺失响应，自动补齐占位 `tool` 响应。
 * 3. 任何没有前置 `assistant(tool_calls)` 认领的孤儿 `role: "tool"`，降级为 `role: "user"`。
 */
export function sanitizeToolMessageProtocol(messages: LLMMessage[]): LLMMessage[] {
  const out: LLMMessage[] = [];
  let i = 0;

  while (i < messages.length) {
    const cur = messages[i];
    if (cur.role === "assistant" && cur.tool_calls?.length) {
      const expected = cur.tool_calls;
      const expectedIds = new Set(expected.map((tc) => tc.id));
      const matchedTools = new Map<string, LLMMessage>();
      const deferredOthers: LLMMessage[] = [];

      let j = i + 1;
      while (j < messages.length) {
        const next = messages[j];
        // 遇到下一条 assistant，说明当前 tool_calls 组结束
        if (next.role === "assistant") break;
        if (next.role === "tool" && next.tool_call_id && expectedIds.has(next.tool_call_id)) {
          if (!matchedTools.has(next.tool_call_id)) {
            matchedTools.set(next.tool_call_id, next);
          }
          j += 1;
          // 已收齐全部预期 tool 响应，后续 user 消息保留原位不再吞入
          if (matchedTools.size === expectedIds.size) break;
        } else if (next.role === "tool") {
          // 非本组 tool（孤儿），降级为 user 放到本组后
          deferredOthers.push({ role: "user", content: next.content });
          j += 1;
        } else {
          // 夹在 tool_calls 与 tool 之间的 user/system 提示，挪到本组 tool 响应之后
          deferredOthers.push(next);
          j += 1;
        }
      }

      out.push(cur);
      for (const tc of expected) {
        const found = matchedTools.get(tc.id);
        if (found) {
          out.push(found);
        } else {
          out.push({
            role: "tool",
            tool_call_id: tc.id,
            name: tc.function.name,
            content: `[${tc.function.name}] 未执行：前序步骤已暂停或中断`,
          });
        }
      }
      out.push(...deferredOthers);
      i = j;
      continue;
    }

    if (cur.role === "tool") {
      // 孤儿 tool 消息：降级为 user，避免上游 400
      out.push({ role: "user", content: cur.content });
      i += 1;
      continue;
    }

    out.push(cur);
    i += 1;
  }

  return out;
}

/** 把超长的工具观察降级：摘要行 + 保留开头一段证据，防单条证据撑爆输入 */
function degradeToolObservation(content: string): string {
  const line = extractToolSummary(content) ?? "";
  const idx = content.indexOf("【证据摘录】");
  if (idx < 0) {
    return content.length > 400 ? `${content.slice(0, 400)}…` : content;
  }
  const evidence = content.slice(idx + "【证据摘录】".length).trim();
  const tail =
    evidence.length > KEEP_DEGRADE_EVIDENCE_CHARS
      ? `${evidence.slice(0, KEEP_DEGRADE_EVIDENCE_CHARS)}…`
      : evidence;
  return `${line}\n【证据摘录·截断】\n${tail}`;
}

/**
 * 压缩 agent 对话历史供 LLM 输入（不暴力丢信息）：
 * - 触发：消息条数超阈值，或估算 token 超预算（覆盖「条数不多但单条证据巨大」）
 * - 用户消息（目标/跟进/决策）全部保留——意图不丢
 * - 旧 assistant 思考截断到 120 字——保住推理脉络，连续思考折叠
 * - 旧工具观察 → 摘要行（丢弃证据，保留"做了什么"）
 * - 最近 MAX_FULL_MESSAGES 条全量；其中单条超长的工具观察降级为摘要+证据片段
 * 只压缩发给模型的视图，不改持久化状态。
 */
export function compactAgentMessages(
  messages: LLMMessage[],
  options?: { overheadTokens?: number },
): LLMMessage[] {
  const overhead = Math.max(0, options?.overheadTokens ?? 0);
  const totalTokens =
    overhead + messages.reduce((sum, m) => sum + estimateMessageTokens(m), 0);
  const overBudget = totalTokens > MAX_CONTEXT_TOKENS;
  if (messages.length <= MIN_COMPACT_MESSAGES && !overBudget) return messages;

  let splitIdx = Math.max(0, messages.length - MAX_FULL_MESSAGES);
  // 避免把 keep 窗口切在 assistant(tool_calls) 与其 tool 响应之间：把开头的孤立 tool 归入 old
  while (splitIdx < messages.length && messages[splitIdx]?.role === "tool") {
    splitIdx += 1;
  }
  const keep = messages.slice(splitIdx);
  const old = messages.slice(0, splitIdx);

  const preserved: LLMMessage[] = [];
  const toolSummaries: string[] = [];

  for (const m of old) {
    if (m.role === "assistant") {
      const t = m.content.trim();
      if (t) {
        preserved.push({
          role: "assistant",
          content: t.length > OLD_THOUGHT_CAP ? `${t.slice(0, OLD_THOUGHT_CAP)}…` : t,
        });
      }
    } else if (isToolObservationMessage(m)) {
      const line = extractToolSummary(m.content);
      if (line) toolSummaries.push(line);
    } else {
      // 用户目标 / 跟进 / 决策 / 系统提示：完整保留（短而关键）
      preserved.push(m);
    }
  }

  const result: LLMMessage[] = mergeConsecutiveAssistant(preserved);

  if (toolSummaries.length > 0) {
    const unique = [...new Set(toolSummaries)].slice(-30);
    result.push({
      role: "user",
      content: `【已执行步骤摘要】\n${unique.join("\n")}\n如需某步细节，请用工具重新读取。`,
    });
  }

  // keep 窗口内最近一条 write 观察不降级（其余超长观察降级为摘要+片段）
  const lastWriteIdx = keep.findLastIndex((m) => isWriteToolObservation(m));
  const trimmedKeep = keep.map((m, i) =>
    isToolObservationMessage(m)
    && estimateTokens(m.content) > MAX_KEEP_SINGLE_TOKENS
    && i !== lastWriteIdx
      ? { ...m, content: degradeToolObservation(m.content) }
      : m,
  );

  result.push(...trimmedKeep);
  return sanitizeToolMessageProtocol(result);
}
