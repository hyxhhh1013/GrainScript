import { memo, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Loader2,
  Minus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgentPlan, AgentSubTask } from "@/contracts/agent";

/** 每个子任务的状态元数据：文案 + 图标 + 文字样式 */
interface StatusMeta {
  label: string;
  textCls: string;
  icon: ReactNode;
}

const SUB_STATUS: Record<AgentSubTask["status"], StatusMeta> = {
  pending: {
    label: "待处理",
    textCls: "text-muted-foreground",
    icon: <Circle className="h-3 w-3 text-muted-foreground/50" />,
  },
  running: {
    label: "执行中",
    textCls: "font-medium text-foreground",
    icon: <Loader2 className="h-3 w-3 animate-spin text-foreground/80" />,
  },
  done: {
    label: "完成",
    textCls: "text-muted-foreground/75",
    icon: <Check className="h-3 w-3 text-[#1a8a5a]" />,
  },
  skipped: {
    label: "跳过",
    textCls: "text-muted-foreground/60",
    icon: <Minus className="h-3 w-3 text-muted-foreground/50" />,
  },
};

/**
 * Agent 本轮 Plan 的子任务进度卡。
 * 默认展开；每子任务带状态图标/文案，当前执行子任务高亮，顶部进度条示意整体完成度。
 */
export const AgentPlanCard = memo(function AgentPlanCard({
  plan,
  defaultOpen = true,
  /** 顶栏内：限制列表高度，避免把对话区和输入框挤没 */
  compact = false,
  /** 本轮已停：running 不再转圈，避免和「等你回复」打架 */
  paused = false,
}: {
  plan: AgentPlan;
  defaultOpen?: boolean;
  compact?: boolean;
  paused?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const total = plan.subtasks.length;
  const done = plan.subtasks.filter(
    (s) => s.status === "done" || s.status === "skipped",
  ).length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  return (
    <div className="mt-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 text-left text-[11px]"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
        )}
        <span className="font-medium text-foreground/90">子任务进度</span>
        <span className="shrink-0 rounded-full border border-border/70 bg-white px-1.5 py-0.2 text-[10px] font-medium tabular-nums text-muted-foreground">
          {done}/{total}
        </span>
        <span className="ml-1.5 h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-border/80">
          <span
            className="block h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </span>
      </button>
      {open ? (
        <ol
          className={cn(
            "mt-2 space-y-1",
            compact && "max-h-28 overflow-y-auto overscroll-contain pr-0.5",
          )}
        >
          {plan.subtasks.map((s) => {
            const waiting = paused && s.status === "running";
            const isActive = !paused && s.status === "running";
            const meta = waiting
              ? {
                  label: "等你决定",
                  textCls: "text-[#b45309]",
                  icon: <Circle className="h-3 w-3 text-[#d97706]" />,
                }
              : (SUB_STATUS[s.status] ?? SUB_STATUS.pending);
            return (
              <li
                key={s.id}
                className={cn(
                  "flex items-start gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] leading-snug transition-colors",
                  isActive && "border border-border/60 bg-white shadow-2xs",
                  meta.textCls,
                )}
              >
                <span className="mt-0.5 shrink-0">{meta.icon}</span>
                <span
                  className={cn(
                    "min-w-0 flex-1 break-words",
                    s.status === "done" && "line-through opacity-65",
                  )}
                >
                  {s.title}
                </span>
                <span
                  className={cn(
                    "shrink-0 text-[10px]",
                    isActive ? "font-medium text-foreground" : "text-muted-foreground/75",
                  )}
                >
                  {meta.label}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
});
