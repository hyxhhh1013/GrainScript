"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  AGENT_FEEDBACK_COMMENT_MAX,
  AGENT_FEEDBACK_TAG_LABEL,
  AGENT_FEEDBACK_TAGS,
  type AgentFeedbackRating,
  type AgentFeedbackTag,
  type AgentTurnFeedback,
} from "@/contracts/agent-feedback";

interface AgentTurnFeedbackProps {
  value: AgentTurnFeedback | null;
  onRate: (
    rating: AgentFeedbackRating | null,
    extra?: { tags?: AgentFeedbackTag[]; comment?: string },
  ) => void;
  /** 本轮可复制的助手回复正文（为空时隐藏复制按钮） */
  copyText?: string;
  /** 历史轮次：没评过时隐藏，鼠标移上或键盘聚焦才出现 */
  revealOnHover?: boolean;
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 降级到 textarea 方案
    }
  }
  if (typeof document === "undefined") return false;
  const el = document.createElement("textarea");
  el.value = text;
  el.setAttribute("readonly", "");
  el.style.position = "fixed";
  el.style.opacity = "0";
  document.body.appendChild(el);
  el.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    document.body.removeChild(el);
  }
  return ok;
}

/** 回复末尾的赞 / 踩 / 复制。踩时可选原因和一句话；再点一次已选的图标撤销。 */
export function AgentTurnFeedbackBar({
  value,
  onRate,
  copyText,
  revealOnHover = false,
}: AgentTurnFeedbackProps) {
  const [open, setOpen] = useState(false);
  const [tags, setTags] = useState<AgentFeedbackTag[]>([]);
  const [comment, setComment] = useState("");
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rating = value?.rating ?? null;
  const canCopy = Boolean(copyText && copyText.trim());

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    if (!copyText?.trim()) return;
    const ok = await copyToClipboard(copyText);
    if (!ok) {
      toast.error("复制失败，请手动选中复制");
      return;
    }
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
  };

  const clickUp = () => {
    setOpen(false);
    onRate(rating === "up" ? null : "up");
  };
  const clickDown = () => {
    if (rating === "down") {
      setOpen(false);
      onRate(null);
      return;
    }
    setTags(value?.tags ?? []);
    setComment(value?.comment ?? "");
    setOpen(true);
    onRate("down");
  };
  const toggleTag = (tag: AgentFeedbackTag) =>
    setTags((cur) => (cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]));
  const submit = () => {
    setOpen(false);
    onRate("down", { tags, comment: comment.trim() || undefined });
  };

  const hidden = revealOnHover && !rating && !open;

  return (
    <div
      className={cn(
        "pl-1",
        hidden && "h-0 overflow-hidden opacity-0 transition-all group-hover:h-auto group-hover:opacity-100 hover:h-auto hover:opacity-100 focus-within:h-auto focus-within:opacity-100",
      )}
    >
      <div className="flex items-center gap-1 text-[11px] text-muted-foreground/70">
        <button
          type="button"
          title="有帮助"
          aria-label="有帮助"
          aria-pressed={rating === "up"}
          onClick={clickUp}
          className={cn(
            "rounded-md p-1 transition-colors hover:bg-muted hover:text-foreground",
            rating === "up" && "text-[#1a5632]",
          )}
        >
          <ThumbsUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="没帮助"
          aria-label="没帮助"
          aria-pressed={rating === "down"}
          onClick={clickDown}
          className={cn(
            "rounded-md p-1 transition-colors hover:bg-muted hover:text-foreground",
            rating === "down" && "text-destructive",
          )}
        >
          <ThumbsDown className="h-3.5 w-3.5" />
        </button>
        {canCopy ? (
          <button
            type="button"
            title={copied ? "已复制" : "复制回复"}
            aria-label={copied ? "已复制" : "复制回复"}
            onClick={() => void handleCopy()}
            className={cn(
              "rounded-md p-1 transition-colors hover:bg-muted hover:text-foreground",
              copied && "text-[#1a5632]",
            )}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        ) : null}
        {copied ? <span className="text-[#1a5632]">已复制</span> : null}
        {rating === "down" && !open && value?.tags.length ? (
          <span className="truncate">
            {value.tags.map((t) => AGENT_FEEDBACK_TAG_LABEL[t]).join("、")}
          </span>
        ) : null}
        {rating && !open && !copied ? <span className="text-muted-foreground/70">已记下</span> : null}
      </div>
      {open ? (
        <div className="mt-1.5 space-y-2 rounded-xl border border-border/80 bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <p className="text-[11px] text-muted-foreground">哪里不对？（可多选，可不选）</p>
          <div className="flex flex-wrap gap-1.5">
            {AGENT_FEEDBACK_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                aria-pressed={tags.includes(tag)}
                onClick={() => toggleTag(tag)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
                  tags.includes(tag)
                    ? "border-primary bg-primary font-medium text-primary-foreground"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {AGENT_FEEDBACK_TAG_LABEL[tag]}
              </button>
            ))}
          </div>
          <Textarea
            value={comment}
            maxLength={AGENT_FEEDBACK_COMMENT_MAX}
            onChange={(e) => setComment(e.target.value)}
            placeholder="想补充一句也可以，比如你本来希望它做什么"
            className="min-h-[56px] text-xs"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" onClick={() => setOpen(false)}>
              收起
            </Button>
            <Button type="button" size="sm" className="h-7 text-xs" onClick={submit}>
              提交
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
