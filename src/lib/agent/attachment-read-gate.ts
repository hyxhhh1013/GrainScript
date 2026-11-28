/**
 * 附件没读到末尾时，不允许入库。
 * 同一次会话里只要有一次读到末尾，后面的半页重读不再挡住。
 */

export interface AttachmentReadObservation {
  tool: string;
  success: boolean;
  data?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readFinished(data: Record<string, unknown>): boolean {
  if (data.hasMore === false) return true;
  const offset = Number(data.offset);
  const total = Number(data.totalChars);
  const text = typeof data.text === "string" ? data.text : "";
  return Number.isFinite(offset) && Number.isFinite(total) && total >= 0 && offset + text.length >= total;
}

/** 返回给模型的下一页提示；可以入库时返回 null。没有附件 id 的粘贴表不走这里。 */
export function attachmentReadGap(
  observations: readonly AttachmentReadObservation[],
  fileId: string,
): string | null {
  const id = fileId.trim();
  if (!id) return null;
  let saw = false;
  let bestNext: number | null = null;
  for (const obs of observations) {
    if (obs.tool !== "read_attachment" || !obs.success || !isRecord(obs.data)) continue;
    if (String(obs.data.fileId ?? "") !== id) continue;
    saw = true;
    if (readFinished(obs.data)) return null;
    const next = Number(obs.data.nextOffset);
    if (Number.isFinite(next)) bestNext = bestNext == null ? next : Math.max(bestNext, next);
  }
  if (!saw) {
    return `这份附件还没读过。先 read_attachment（fileId=${id}），读到末尾后再入库。`;
  }
  const where = bestNext != null ? `offset=${bestNext}` : "下一页的 offset";
  return `这份附件还没读完。下一页请用 ${where} 继续 read_attachment，读到末尾后再入库。`;
}
