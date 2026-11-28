"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import type { ChartRegistryField } from "@/contracts/chart-style";
import { CHART_STYLE_PRESET_LABELS } from "@/contracts/chart-style";

interface ChartFieldFormProps {
  fields: ChartRegistryField[];
  values: Record<string, string | number | boolean>;
  onChange: (key: string, value: string | number | boolean) => void;
  compact?: boolean;
}

function presetLabel(value: string): string {
  if (value in CHART_STYLE_PRESET_LABELS) {
    return CHART_STYLE_PRESET_LABELS[value as keyof typeof CHART_STYLE_PRESET_LABELS];
  }
  return value;
}

function parseJsonArray(raw: string | number | boolean | undefined): Array<Record<string, unknown>> | null {
  if (raw === undefined || raw === null || raw === "") return [];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return null;
    if (parsed.every((item) => typeof item === "object" && item !== null && !Array.isArray(item))) {
      return parsed as Array<Record<string, unknown>>;
    }
    return null;
  } catch {
    return null;
  }
}

function SignificanceListEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const [rawMode, setRawMode] = useState(false);
  const items = parseJsonArray(value);

  if (rawMode || items === null) {
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-[#6b7c72]">JSON 模式</span>
          {items !== null && (
            <button
              type="button"
              className="text-[10px] text-[#1a5632] underline"
              onClick={() => setRawMode(false)}
            >
              切换可视化
            </button>
          )}
        </div>
        <Input
          className="h-7 font-mono text-[11px]"
          placeholder='[{"category":0,"value":"**"}]'
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    );
  }

  const commit = (next: Array<Record<string, unknown>>) => {
    onChange(next.length > 0 ? JSON.stringify(next) : "");
  };

  return (
    <div className="space-y-1.5 rounded-md border border-[#1a5632]/12 bg-[#faf9f6] p-2">
      <div className="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-6 gap-0.5 px-1.5 text-[10px]"
          onClick={() => commit([...items, { category: 0, value: "*" }])}
        >
          <Plus className="h-2.5 w-2.5" /> 单柱星号
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-6 gap-0.5 px-1.5 text-[10px]"
          onClick={() => commit([...items, { fromCategory: 0, toCategory: 1, value: "*" }])}
        >
          <Plus className="h-2.5 w-2.5" /> 跨类括号
        </Button>
        <button
          type="button"
          className="ml-auto text-[10px] text-[#6b7c72] hover:text-[#1a5632]"
          onClick={() => setRawMode(true)}
        >
          JSON
        </button>
      </div>
      {items.map((item, idx) => {
        const isBracket = "fromCategory" in item || "toCategory" in item;
        return (
          <div key={idx} className="flex items-center gap-1 text-[10px]">
            {isBracket ? (
              <>
                <span className="shrink-0 text-[#6b7c72]">类</span>
                <Input
                  type="number"
                  min={0}
                  className="h-6 w-11 px-1 text-[10px]"
                  value={String(item.fromCategory ?? 0)}
                  onChange={(e) => {
                    const copy = [...items];
                    copy[idx] = { ...item, fromCategory: Number(e.target.value) || 0 };
                    commit(copy);
                  }}
                />
                <span className="text-[#6b7c72]">→</span>
                <Input
                  type="number"
                  min={0}
                  className="h-6 w-11 px-1 text-[10px]"
                  value={String(item.toCategory ?? 1)}
                  onChange={(e) => {
                    const copy = [...items];
                    copy[idx] = { ...item, toCategory: Number(e.target.value) || 0 };
                    commit(copy);
                  }}
                />
              </>
            ) : (
              <>
                <span className="shrink-0 text-[#6b7c72]">类序号</span>
                <Input
                  type="number"
                  min={0}
                  className="h-6 w-12 px-1 text-[10px]"
                  value={String(item.category ?? 0)}
                  onChange={(e) => {
                    const copy = [...items];
                    copy[idx] = { ...item, category: Number(e.target.value) || 0 };
                    commit(copy);
                  }}
                />
              </>
            )}
            <select
              className="h-6 rounded border bg-white px-1 text-[10px]"
              value={String(item.value ?? "*")}
              onChange={(e) => {
                const copy = [...items];
                copy[idx] = { ...item, value: e.target.value };
                commit(copy);
              }}
            >
              <option value="*">*</option>
              <option value="**">**</option>
              <option value="***">***</option>
              <option value="ns">ns</option>
              <option value="a">a</option>
              <option value="b">b</option>
              <option value="c">c</option>
            </select>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="ml-auto h-5 w-5 shrink-0"
              onClick={() => commit(items.filter((_, i) => i !== idx))}
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          </div>
        );
      })}
    </div>
  );
}

function PeakGuideListEditor({
  kind,
  value,
  onChange,
}: {
  kind: "peaks" | "guides";
  value: string;
  onChange: (next: string) => void;
}) {
  const [rawMode, setRawMode] = useState(false);
  const items = parseJsonArray(value);

  if (rawMode || items === null) {
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-[#6b7c72]">JSON 模式</span>
          {items !== null && (
            <button
              type="button"
              className="text-[10px] text-[#1a5632] underline"
              onClick={() => setRawMode(false)}
            >
              切换可视化
            </button>
          )}
        </div>
        <Input
          className="h-7 font-mono text-[11px]"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    );
  }

  const commit = (next: Array<Record<string, unknown>>) => {
    onChange(next.length > 0 ? JSON.stringify(next) : "");
  };

  return (
    <div className="space-y-1.5 rounded-md border border-[#1a5632]/12 bg-[#faf9f6] p-2">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-6 gap-0.5 px-1.5 text-[10px]"
          onClick={() =>
            commit([
              ...items,
              kind === "peaks" ? { x: 26.6, label: "", marker: "diamond" } : { x: 1600, label: "" },
            ])
          }
        >
          <Plus className="h-2.5 w-2.5" /> {kind === "peaks" ? "添加峰位" : "添加参考线"}
        </Button>
        <button
          type="button"
          className="ml-auto text-[10px] text-[#6b7c72] hover:text-[#1a5632]"
          onClick={() => setRawMode(true)}
        >
          JSON
        </button>
      </div>
      {items.map((item, idx) => (
        <div key={idx} className="flex items-center gap-1 text-[10px]">
          <span className="shrink-0 text-[#6b7c72]">x</span>
          <Input
            type="number"
            step="any"
            className="h-6 w-16 px-1 text-[10px]"
            value={String(item.x ?? "")}
            onChange={(e) => {
              const copy = [...items];
              copy[idx] = { ...item, x: e.target.value === "" ? 0 : Number(e.target.value) };
              commit(copy);
            }}
          />
          <Input
            className="h-6 flex-1 px-1.5 text-[10px]"
            placeholder="名称 (如 (002))"
            value={String(item.label ?? "")}
            onChange={(e) => {
              const copy = [...items];
              copy[idx] = { ...item, label: e.target.value };
              commit(copy);
            }}
          />
          {kind === "peaks" && (
            <select
              className="h-6 rounded border bg-white px-1 text-[10px]"
              value={String(item.marker ?? "diamond")}
              onChange={(e) => {
                const copy = [...items];
                copy[idx] = { ...item, marker: e.target.value };
                commit(copy);
              }}
            >
              <option value="diamond">◆</option>
              <option value="triangle">▲</option>
              <option value="star">★</option>
              <option value="circle">●</option>
            </select>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-5 w-5 shrink-0"
            onClick={() => commit(items.filter((_, i) => i !== idx))}
          >
            <Trash2 className="h-3 w-3" />
          </Button>
        </div>
      ))}
    </div>
  );
}

export function ChartFieldForm({ fields, values, onChange, compact }: ChartFieldFormProps) {
  const labelClass = compact ? "text-[10px]" : "text-xs";
  const inputClass = compact ? "h-7 text-xs mt-0.5" : "h-8 text-xs mt-1";

  return (
    <div className={`grid gap-2 ${compact ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}>
      {fields.map((field) => {
        const val = values[field.key];
        if (field.type === "boolean") {
          const checked = val === true || val === "true";
          return (
            <div key={field.key} className="flex items-center justify-between rounded border px-2 py-1.5 col-span-1">
              <Label className={labelClass}>{field.label}</Label>
              <Checkbox
                checked={checked}
                onCheckedChange={(v) => onChange(field.key, v === true)}
              />
            </div>
          );
        }
        if (field.type === "select" && field.options) {
          return (
            <div key={field.key}>
              <Label className={labelClass}>{field.label}</Label>
              <Select
                value={String(val ?? field.default ?? "")}
                onValueChange={(v) => v && onChange(field.key, v)}
              >
                <SelectTrigger className={inputClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {field.options.map((opt) => (
                    <SelectItem key={opt} value={opt} className="text-xs">
                      {field.key === "preset" ? presetLabel(opt) : opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        }
        if (field.type === "number") {
          return (
            <div key={field.key}>
              <Label className={labelClass}>{field.label}</Label>
              <Input
                type="number"
                className={inputClass}
                min={field.min}
                max={field.max}
                step={field.step ?? 1}
                value={String(val ?? field.default ?? "")}
                onChange={(e) => onChange(field.key, e.target.value === "" ? "" : Number(e.target.value))}
              />
            </div>
          );
        }
        if (field.key === "significance") {
          return (
            <div key={field.key} className="col-span-2">
              <Label className={labelClass}>显著性标注</Label>
              <div className="mt-0.5">
                <SignificanceListEditor
                  value={String(val ?? "")}
                  onChange={(next) => onChange(field.key, next)}
                />
              </div>
            </div>
          );
        }
        if (field.key === "peaks" || field.key === "guides") {
          return (
            <div key={field.key} className="col-span-2">
              <Label className={labelClass}>{field.key === "peaks" ? "峰位标记" : "竖直参考线"}</Label>
              <div className="mt-0.5">
                <PeakGuideListEditor
                  kind={field.key}
                  value={String(val ?? "")}
                  onChange={(next) => onChange(field.key, next)}
                />
              </div>
            </div>
          );
        }
        return (
          <div key={field.key}>
            <Label className={labelClass}>{field.label}</Label>
            <Input
              className={inputClass}
              value={String(val ?? field.default ?? "")}
              onChange={(e) => onChange(field.key, e.target.value)}
            />
          </div>
        );
      })}
    </div>
  );
}
