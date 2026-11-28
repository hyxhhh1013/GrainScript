"use client";

import { Checkbox } from "@/components/ui/checkbox";
import {
  confirmCellLabel,
  confirmWidthWarning,
  type DataConfirmItem,
} from "@/lib/agent/hitl/data-confirm-view";
import { cn } from "@/lib/utils";

export function DataConfirmList({
  items,
  selected,
  onToggle,
  onSetAll,
  className,
  listClassName,
}: {
  items: DataConfirmItem[];
  selected: Set<number> | null;
  onToggle: (idx: number, checked: boolean) => void;
  onSetAll: (checked: boolean) => void;
  className?: string;
  listClassName?: string;
}) {
  const selectedCount = selected?.size ?? 0;
  return (
    <div className={cn(className)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          共 {items.length} 项，已选 {selectedCount} 项。取消勾选的不会写入。
        </span>
        <div className="flex shrink-0 gap-2">
          <button type="button" className="text-[11px] font-medium text-foreground hover:underline" onClick={() => onSetAll(true)}>
            全选
          </button>
          <button type="button" className="text-[11px] text-muted-foreground hover:text-foreground hover:underline" onClick={() => onSetAll(false)}>
            全不选
          </button>
        </div>
      </div>
      <ul className={cn("space-y-2 overflow-y-auto", listClassName)}>
        {items.map((item, idx) => {
          const checked = selected?.has(idx) ?? false;
          const headers = item.headers ?? [];
          const columns = item.locator?.columns;
          const columnLine = headers.length === 0
            ? ""
            : headers.map((header, index) => {
              const number = columns && columns[index] != null
                ? columns[index]! + 1
                : (item.locator ? item.locator.colStart + index + 1 : index + 1);
              return `列${number} ${header.trim() || "空白"}`;
            }).join("   ");
          const widthWarning = item.kind === "table"
            ? confirmWidthWarning(item.rowCount, headers.length)
            : null;
          const headerRow = item.locator
            ? (item.locator.headerless ? "无表头" : `表头在第 ${item.locator.headerRow + 1} 行`)
            : "";
          return (
            <li key={`${item.kind}-${item.fileName}-${idx}`} className="rounded-lg border border-border/70 bg-white p-2.5">
              <label className="flex cursor-pointer items-start gap-2.5">
                <Checkbox
                  className="mt-0.5"
                  checked={checked}
                  onCheckedChange={(value) => onToggle(idx, value === true)}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground/80">
                      {item.kind === "figure" ? "已有图" : "数据表"}
                    </span>
                    <span className="text-[13px] font-medium text-foreground">{item.label}</span>
                  </span>
                  <span className="mt-1 block text-[11px] leading-5 text-muted-foreground">
                    {item.fileName}
                    {item.sheetName ? ` · ${item.sheetName}` : ""}
                    {item.kind === "table" && item.rowCount != null ? ` · ${item.rowCount} 行` : ""}
                    {item.kind === "figure" && (item.readings?.length ?? 0) > 0
                      ? ` · 读出 ${item.readings?.length} 个数值，核对后才会用于写作`
                      : ""}
                    {item.kind === "figure" && (item.readings?.length ?? 0) === 0
                      ? " · 没读出数值，勾选后只登记图片"
                      : ""}
                  </span>
                  {item.readings && item.readings.length > 0 ? (
                    <span className="mt-1 block whitespace-pre-wrap text-[11px] leading-5 text-foreground">
                      {item.readings.map((reading) => (
                        `${reading.series}：${reading.y}${reading.unit ? ` ${reading.unit}` : ""}${reading.x ? `（${reading.x}）` : ""}`
                      )).join("\n")}
                    </span>
                  ) : null}
                  {headerRow ? (
                    <span className="mt-1 block text-[11px] text-foreground/85">
                      {item.sheetName ? `${item.sheetName} · ` : ""}{headerRow}
                    </span>
                  ) : null}
                  {item.readingNote ? (
                    <span className="mt-1 block whitespace-pre-wrap text-[11px] leading-5 text-amber-800">{item.readingNote}</span>
                  ) : null}
                  {columnLine ? (
                    <span className="mt-1 block overflow-x-auto whitespace-nowrap text-[11px] text-foreground/85">
                      {columnLine}
                    </span>
                  ) : null}
                  {item.kind === "table" && item.claimEstimate != null ? (
                    <span className="mt-1 block text-[11px] text-foreground">
                      勾选后大约 {item.claimEstimate} 条声明
                    </span>
                  ) : null}
                  {widthWarning ? (
                    <span className="mt-0.5 block text-[11px] text-amber-800">{widthWarning}</span>
                  ) : null}
                  {item.preview && item.preview.length > 0 ? (
                    <span className="mt-1.5 block overflow-x-auto rounded border border-border/50 bg-muted/25 px-2 py-1 font-mono text-[10px] leading-4 text-foreground/85">
                      {item.preview.map((row, rowIndex) => (
                        <span key={rowIndex} className="block whitespace-nowrap">
                          {row.map((cell) => confirmCellLabel(cell)).join(" | ")}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
