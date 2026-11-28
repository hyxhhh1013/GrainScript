"use client";

import { Button } from "@/components/ui/button";
import { Loader2, Plus, Trash2, Key, CheckCircle2, XCircle, Cpu, Zap, Settings2 } from "lucide-react";
import type {
  AdminAiStatusProvider,
  AdminIllustrationProviderStatus,
  AdminSettingRecord,
  AiProviderKey,
} from "@/contracts/admin";
import {
  DEFAULT_ARK_BASE_URL,
  DEFAULT_SEEDREAM_MODEL,
  DEFAULT_ZHIPU_IMAGE_MODEL,
} from "@/contracts/illustration";

export interface ProviderCardConfig {
  provider: AiProviderKey;
  name: string;
  hint: string;
  apiKeyPrefix: string;
  modelKey: string;
  modelOptions: readonly string[];
}

const SOURCE_LABEL: Record<string, string> = { db: "DB", env: "env", default: "默认" };

export function AiProviderCard(props: {
  config: ProviderCardConfig;
  status: AdminAiStatusProvider | undefined;
  visionStatus?: AdminAiStatusProvider;
  dbKeys: AdminSettingRecord[];
  testing: boolean;
  onTest: () => void;
  onEditModel: () => void;
  onEditVisionModel?: () => void;
  onAddKey: () => void;
  onEditKey: (key: string) => void;
  onDeleteKey: (key: string) => void;
}) {
  const { config: p, status, visionStatus, dbKeys, testing } = props;
  const ready = Boolean(status && (status.enabled || status.keyCount > 0));
  return (
    <div className="rounded-xl border border-[#1a5632]/10 bg-white p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[#1a5632]" />
          <span className="text-sm font-medium text-[#122820]">{p.name}</span>
          {ready
            ? <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
            : <XCircle className="h-3.5 w-3.5 text-red-400" />}
        </div>
        <Button
          variant="outline" size="sm" className="gap-1" disabled={testing}
          onClick={props.onTest}
        >
          {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
          测试连接
        </Button>
      </div>

      <div className="text-[10px] text-[#9aa8a0]">{p.hint}</div>

      <div className="rounded-lg bg-[#faf9f6] px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-xs text-[#6b7c72] shrink-0">当前生效模型</span>
        <span className="flex items-center gap-2 min-w-0">
          <code className="text-xs font-mono text-[#122820] truncate">{status?.model ?? "—"}</code>
          {status && (
            <span className={`text-[9px] px-1.5 py-0.5 rounded-full shrink-0 ${
              status.modelSource === "db"
                ? "bg-[#1a5632]/10 text-[#1a5632]"
                : status.modelSource === "env"
                  ? "bg-amber-100 text-amber-700"
                  : "bg-[#e8e4dc] text-[#6b7c72]"
            }`}>
              {SOURCE_LABEL[status.modelSource]}
            </span>
          )}
        </span>
      </div>
      {visionStatus && (
        <div className="rounded-lg bg-[#faf9f6] px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-xs text-[#6b7c72] shrink-0">视觉模型</span>
          <span className="flex items-center gap-2 min-w-0">
            <code className="text-xs font-mono text-[#122820] truncate">{visionStatus.model}</code>
            <span className={`text-[9px] px-1.5 py-0.5 rounded-full shrink-0 ${
              visionStatus.modelSource === "db"
                ? "bg-[#1a5632]/10 text-[#1a5632]"
                : visionStatus.modelSource === "env"
                  ? "bg-amber-100 text-amber-700"
                  : "bg-[#e8e4dc] text-[#6b7c72]"
            }`}>
              {SOURCE_LABEL[visionStatus.modelSource]}
            </span>
          </span>
        </div>
      )}

      <div>
        <div className="text-xs text-[#6b7c72] mb-1">可用 Key（{status?.keyCount ?? 0}）</div>
        <div className="flex flex-wrap gap-1.5">
          {(status?.keys ?? []).map((k, i) => (
            <code key={i} className="text-[10px] font-mono px-2 py-1 rounded bg-[#f4f2ec] text-[#6b7c72]">{k}</code>
          ))}
          {(status?.keys ?? []).length === 0 && (
            <span className="text-xs text-[#9aa8a0]">未配置</span>
          )}
        </div>
      </div>

      <div className="border-t border-[#1a5632]/5 pt-2 space-y-1">
        <div className="text-xs text-[#6b7c72]">DB 已存 Key（可多填，自动轮转）</div>
        {dbKeys.map((k) => (
          <div key={k.key} className="flex items-center justify-between gap-2 text-xs">
            <code className="font-mono text-[#122820] truncate">{k.key}</code>
            <span className="flex items-center gap-0.5 shrink-0">
              <code className="font-mono text-[#9aa8a0]">{k.maskedValue}</code>
              <Button variant="ghost" size="icon" className="h-6 w-6" title="重新设置" onClick={() => props.onEditKey(k.key)}>
                <Key className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 text-red-500" title="删除" onClick={() => props.onDeleteKey(k.key)}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </span>
          </div>
        ))}
        {dbKeys.length === 0 && (
          <div className="text-xs text-[#9aa8a0]">—（在 .env 中配置的 Key 不在此列，仍会被使用）</div>
        )}
      </div>

      <div className="flex items-center gap-2 mt-auto flex-wrap">
        <Button size="sm" variant="outline" className="gap-1 flex-1" onClick={props.onEditModel}>
          <Settings2 className="h-3.5 w-3.5" />配置模型
        </Button>
        {p.provider === "deepseek" && props.onEditVisionModel && (
          <Button size="sm" variant="outline" className="gap-1 flex-1" onClick={props.onEditVisionModel}>
            <Settings2 className="h-3.5 w-3.5" />配置视觉模型
          </Button>
        )}
        <Button size="sm" className="gap-1 flex-1" onClick={props.onAddKey}>
          <Plus className="h-3.5 w-3.5" />添加 Key
        </Button>
      </div>
    </div>
  );
}

export function IllustrationSeedreamCard(props: {
  status: AdminIllustrationProviderStatus | undefined;
  dbKeys: AdminSettingRecord[];
  testing: boolean;
  onTest: () => void;
  onEditModel: () => void;
  onEditBase: () => void;
  onAddKey: () => void;
  onEditKey: (key: string) => void;
  onDeleteKey: (key: string) => void;
}) {
  const seed = props.status;
  return (
    <div className="rounded-xl border border-[#1a5632]/10 bg-white p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[#1a5632]" />
          <span className="text-sm font-medium text-[#122820]">即梦 Seedream</span>
          {seed?.ready
            ? <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
            : <XCircle className="h-3.5 w-3.5 text-red-400" />}
        </div>
        <Button variant="outline" size="sm" className="gap-1" disabled={props.testing} onClick={props.onTest}>
          {props.testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
          测试连接
        </Button>
      </div>
      <div className="text-[10px] text-[#9aa8a0]">火山方舟图生图。Key 填控制台 API Key，模型填接入点 ID。</div>
      <div className="rounded-lg bg-[#faf9f6] px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-xs text-[#6b7c72] shrink-0">当前模型</span>
        <span className="flex items-center gap-2 min-w-0">
          <code className="text-xs font-mono text-[#122820] truncate">{seed?.model ?? DEFAULT_SEEDREAM_MODEL}</code>
          {seed && (
            <span className={`text-[9px] px-1.5 py-0.5 rounded-full shrink-0 ${
              seed.modelSource === "db"
                ? "bg-[#1a5632]/10 text-[#1a5632]"
                : seed.modelSource === "env"
                  ? "bg-amber-100 text-amber-700"
                  : "bg-[#e8e4dc] text-[#6b7c72]"
            }`}>
              {SOURCE_LABEL[seed.modelSource]}
            </span>
          )}
        </span>
      </div>
      <div className="rounded-lg bg-[#faf9f6] px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-xs text-[#6b7c72] shrink-0">接口地址</span>
        <code className="text-[10px] font-mono text-[#122820] truncate">{seed?.baseUrl ?? DEFAULT_ARK_BASE_URL}</code>
      </div>
      <div>
        <div className="text-xs text-[#6b7c72] mb-1">可用 Key（{seed?.keyCount ?? 0}）</div>
        <div className="flex flex-wrap gap-1.5">
          {(seed?.keys ?? []).map((k, i) => (
            <code key={i} className="text-[10px] font-mono px-2 py-1 rounded bg-[#f4f2ec] text-[#6b7c72]">{k}</code>
          ))}
          {(seed?.keys ?? []).length === 0 && <span className="text-xs text-[#9aa8a0]">未配置</span>}
        </div>
      </div>
      <div className="border-t border-[#1a5632]/5 pt-2 space-y-1">
        <div className="text-xs text-[#6b7c72]">DB 已存 Key</div>
        {props.dbKeys.map((k) => (
          <div key={k.key} className="flex items-center justify-between gap-2 text-xs">
            <code className="font-mono text-[#122820] truncate">{k.key}</code>
            <span className="flex items-center gap-0.5 shrink-0">
              <code className="font-mono text-[#9aa8a0]">{k.maskedValue}</code>
              <Button variant="ghost" size="icon" className="h-6 w-6" title="重新设置" onClick={() => props.onEditKey(k.key)}>
                <Key className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 text-red-500" title="删除" onClick={() => props.onDeleteKey(k.key)}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </span>
          </div>
        ))}
        {props.dbKeys.length === 0 && (
          <div className="text-xs text-[#9aa8a0]">— 点「添加 Key」写入数据库</div>
        )}
      </div>
      <div className="flex items-center gap-2 mt-auto flex-wrap">
        <Button size="sm" variant="outline" className="gap-1 flex-1" onClick={props.onEditModel}>
          <Settings2 className="h-3.5 w-3.5" />配置模型
        </Button>
        <Button size="sm" variant="outline" className="gap-1 flex-1" onClick={props.onEditBase}>
          <Settings2 className="h-3.5 w-3.5" />接口地址
        </Button>
        <Button size="sm" className="gap-1 flex-1" onClick={props.onAddKey}>
          <Plus className="h-3.5 w-3.5" />添加 Key
        </Button>
      </div>
    </div>
  );
}

export function IllustrationZhipuCard(props: {
  status: AdminIllustrationProviderStatus | undefined;
  dbKeys: AdminSettingRecord[];
  testing: boolean;
  onTest: () => void;
  onEditModel: () => void;
  onAddKey: () => void;
  onEditKey: (key: string) => void;
  onDeleteKey: (key: string) => void;
}) {
  const zimg = props.status;
  return (
    <div className="rounded-xl border border-[#1a5632]/10 bg-white p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[#1a5632]" />
          <span className="text-sm font-medium text-[#122820]">智谱绘图（备选）</span>
          {zimg?.ready
            ? <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
            : <XCircle className="h-3.5 w-3.5 text-red-400" />}
        </div>
        <Button variant="outline" size="sm" className="gap-1" disabled={props.testing} onClick={props.onTest}>
          {props.testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
          测试连接
        </Button>
      </div>
      <div className="text-[10px] text-[#9aa8a0]">可单独配绘图 Key；不配则回退智谱对话 Key。</div>
      <div className="rounded-lg bg-[#faf9f6] px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-xs text-[#6b7c72] shrink-0">当前模型</span>
        <span className="flex items-center gap-2 min-w-0">
          <code className="text-xs font-mono text-[#122820] truncate">{zimg?.model ?? DEFAULT_ZHIPU_IMAGE_MODEL}</code>
          {zimg && (
            <span className={`text-[9px] px-1.5 py-0.5 rounded-full shrink-0 ${
              zimg.modelSource === "db"
                ? "bg-[#1a5632]/10 text-[#1a5632]"
                : zimg.modelSource === "env"
                  ? "bg-amber-100 text-amber-700"
                  : "bg-[#e8e4dc] text-[#6b7c72]"
            }`}>
              {SOURCE_LABEL[zimg.modelSource]}
            </span>
          )}
        </span>
      </div>
      <div>
        <div className="text-xs text-[#6b7c72] mb-1">可用 Key（{zimg?.keyCount ?? 0}）</div>
        <div className="flex flex-wrap gap-1.5">
          {(zimg?.keys ?? []).map((k, i) => (
            <code key={i} className="text-[10px] font-mono px-2 py-1 rounded bg-[#f4f2ec] text-[#6b7c72]">{k}</code>
          ))}
          {(zimg?.keys ?? []).length === 0 && <span className="text-xs text-[#9aa8a0]">未配置</span>}
        </div>
      </div>
      <div className="border-t border-[#1a5632]/5 pt-2 space-y-1">
        <div className="text-xs text-[#6b7c72]">DB 专用绘图 Key</div>
        {props.dbKeys.map((k) => (
          <div key={k.key} className="flex items-center justify-between gap-2 text-xs">
            <code className="font-mono text-[#122820] truncate">{k.key}</code>
            <span className="flex items-center gap-0.5 shrink-0">
              <code className="font-mono text-[#9aa8a0]">{k.maskedValue}</code>
              <Button variant="ghost" size="icon" className="h-6 w-6" title="重新设置" onClick={() => props.onEditKey(k.key)}>
                <Key className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 text-red-500" title="删除" onClick={() => props.onDeleteKey(k.key)}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </span>
          </div>
        ))}
        {props.dbKeys.length === 0 && (
          <div className="text-xs text-[#9aa8a0]">— 不配则使用上方智谱对话 Key</div>
        )}
      </div>
      <div className="flex items-center gap-2 mt-auto flex-wrap">
        <Button size="sm" variant="outline" className="gap-1 flex-1" onClick={props.onEditModel}>
          <Settings2 className="h-3.5 w-3.5" />配置模型
        </Button>
        <Button size="sm" className="gap-1 flex-1" onClick={props.onAddKey}>
          <Plus className="h-3.5 w-3.5" />添加绘图 Key
        </Button>
      </div>
    </div>
  );
}
