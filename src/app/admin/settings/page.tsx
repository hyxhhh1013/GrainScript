"use client";

import { useEffect, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Loader2, Trash2, Key, Zap } from "lucide-react";
import { toast } from "sonner";
import {
  deleteAdminSetting,
  getAiStatus,
  getIllustrationStatus,
  listAdminSettings,
  saveAdminSetting,
  testAiConnection,
  testIllustrationConnection,
  type AdminAiRoles,
  type AdminAiStatusResponse,
  type AdminIllustrationStatus,
  type AdminSettingRecord,
} from "@/services/admin";
import type { AiProviderKey } from "@/contracts/admin";
import type { AgentPhaseId } from "@/contracts/agent-phase";
import {
  DEEPSEEK_MODEL_OPTIONS,
  DEEPSEEK_VISION_MODEL_OPTIONS,
  ZHIPU_MODEL_OPTIONS,
} from "@/lib/models";
import {
  DEFAULT_ARK_BASE_URL,
  DEFAULT_SEEDREAM_MODEL,
  DEFAULT_ZHIPU_IMAGE_MODEL,
  SEEDREAM_MODEL_OPTIONS,
  ZHIPU_IMAGE_MODEL_OPTIONS,
} from "@/contracts/illustration";
import {
  AiProviderCard,
  IllustrationSeedreamCard,
  IllustrationZhipuCard,
  type ProviderCardConfig,
} from "@/components/admin/settings/admin-provider-cards";
import {
  AdminRoleMappingPanel,
  AdminRuntimeSwitchesPanel,
  PHASE_IDS,
  ROLE_LABELS,
  type PhaseDoneUi,
  type PhaseModeUi,
} from "@/components/admin/settings/admin-runtime-panels";

type EditKind = "secret" | "model";

const PROVIDERS: ProviderCardConfig[] = [
  {
    provider: "deepseek",
    name: "DeepSeek",
    hint: "AI 写作、Agent、大纲、翻译；识图走同 Key 的视觉模型",
    apiKeyPrefix: "DEEPSEEK_API_KEY",
    modelKey: "DEEPSEEK_MODEL",
    modelOptions: DEEPSEEK_MODEL_OPTIONS,
  },
  {
    provider: "zhipu",
    name: "智谱",
    hint: "审查和每轮决策卡。点「配置模型」可填自定义模型名",
    apiKeyPrefix: "ZHIPU_API_KEY",
    modelKey: "ZHIPU_MODEL",
    modelOptions: ZHIPU_MODEL_OPTIONS,
  },
];

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<AdminSettingRecord[]>([]);
  const [aiStatus, setAiStatus] = useState<AdminAiStatusResponse | null>(null);
  const [illustrationStatus, setIllustrationStatus] = useState<AdminIllustrationStatus | null>(null);
  const [roles, setRoles] = useState<AdminAiRoles>({
    writer: "deepseek",
    verifier: "deepseek",
    refiner: "deepseek",
    planner: "deepseek",
  });
  const [loading, setLoading] = useState(true);

  // 编辑对话框
  const [showEdit, setShowEdit] = useState(false);
  const [editProvider, setEditProvider] = useState<AiProviderKey>("deepseek");
  const [editKey, setEditKey] = useState("");
  const [editValue, setEditValue] = useState("");
  const [editKind, setEditKind] = useState<EditKind>("secret");
  const [editOptions, setEditOptions] = useState<readonly string[] | null>(null);
  const [customModel, setCustomModel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const [savingRoles, setSavingRoles] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  /** ADMIN-040 运行时开关（明文 SystemSetting） */
  const [oaAutoImport, setOaAutoImport] = useState(true);
  const [writingMaxConcurrent, setWritingMaxConcurrentUi] = useState("2");
  const [agentWriteAutoFix, setAgentWriteAutoFix] = useState(true);
  const [phaseMode, setPhaseMode] = useState<PhaseModeUi>("off");
  const [phaseCard, setPhaseCard] = useState(false);
  const [phaseDone, setPhaseDone] = useState<PhaseDoneUi>("off");
  const [phaseEnforce, setPhaseEnforce] = useState<AgentPhaseId[]>([]);
  const [savingRuntime, setSavingRuntime] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [s, st, ill] = await Promise.allSettled([
      listAdminSettings(),
      getAiStatus(),
      getIllustrationStatus(),
    ]);
    if (s.status === "fulfilled") {
      setSettings(s.value);
      const map = new Map(s.value.map((x) => [x.key, x.maskedValue]));
      const oa = map.get("ENABLE_OA_AUTO_IMPORT");
      if (oa && oa !== "****") {
        setOaAutoImport(!(oa === "0" || oa === "false" || oa === "off" || oa === "no"));
      }
      const conc = map.get("WRITING_MAX_CONCURRENT");
      if (conc && conc !== "****" && /^\d+$/.test(conc)) {
        setWritingMaxConcurrentUi(conc);
      }
      const af = map.get("AGENT_WRITE_AUTO_FIX");
      if (af && af !== "****") {
        setAgentWriteAutoFix(!(af === "0" || af === "false" || af === "off" || af === "no"));
      }
      const phaseModeRaw = map.get("AGENT_PHASE_MODE");
      if (phaseModeRaw && phaseModeRaw !== "****") {
        const v = phaseModeRaw.trim().toLowerCase();
        setPhaseMode(v === "shadow" || v === "enforce" ? v : "off");
      }
      const phaseCardRaw = map.get("AGENT_PHASE_CARD");
      if (phaseCardRaw && phaseCardRaw !== "****") {
        const v = phaseCardRaw.trim().toLowerCase();
        setPhaseCard(v === "1" || v === "true" || v === "on" || v === "yes");
      }
      const phaseDoneRaw = map.get("AGENT_PHASE_DONE");
      if (phaseDoneRaw && phaseDoneRaw !== "****") {
        const v = phaseDoneRaw.trim().toLowerCase();
        setPhaseDone(v === "shadow" || v === "on" ? v : "off");
      }
      const phaseEnforceRaw = map.get("AGENT_PHASE_ENFORCE");
      if (phaseEnforceRaw && phaseEnforceRaw !== "****") {
        const allowed = new Set<string>(PHASE_IDS);
        setPhaseEnforce(
          phaseEnforceRaw
            .split(",")
            .map((part) => part.trim().toLowerCase())
            .filter((id): id is AgentPhaseId => allowed.has(id)),
        );
      }
    } else toast.error("加载设置失败");
    if (st.status === "fulfilled") {
      setAiStatus(st.value);
      setRoles(st.value.roles);
    } else {
      toast.error("加载 AI 状态失败");
    }
    if (ill.status === "fulfilled") {
      setIllustrationStatus(ill.value);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openAddKey = (provider: ProviderCardConfig) => {
    const dbKeys = settings.filter(
      (x) => x.key === provider.apiKeyPrefix || x.key.startsWith(`${provider.apiKeyPrefix}_`),
    );
    const nextName = dbKeys.length === 0
      ? provider.apiKeyPrefix
      : `${provider.apiKeyPrefix}_${dbKeys.length + 1}`;
    setEditProvider(provider.provider);
    setEditKey(nextName);
    setEditValue("");
    setEditKind("secret");
    setEditOptions(null);
    setCustomModel(false);
    setShowEdit(true);
  };

  const openEditModel = (provider: ProviderCardConfig) => {
    const existing = settings.find((x) => x.key === provider.modelKey);
    const current = existing?.maskedValue ?? "";
    setEditProvider(provider.provider);
    setEditKey(provider.modelKey);
    setEditValue(current);
    setEditKind("model");
    setEditOptions(provider.modelOptions);
    setCustomModel(current !== "" && !provider.modelOptions.includes(current));
    setShowEdit(true);
  };

  const openEditVisionModel = () => {
    const existing = settings.find((x) => x.key === "DEEPSEEK_VISION_MODEL");
    const current = existing?.maskedValue ?? "";
    setEditProvider("deepseek");
    setEditKey("DEEPSEEK_VISION_MODEL");
    setEditValue(current);
    setEditKind("model");
    setEditOptions(DEEPSEEK_VISION_MODEL_OPTIONS);
    setCustomModel(
      current !== "" && !(DEEPSEEK_VISION_MODEL_OPTIONS as readonly string[]).includes(current),
    );
    setShowEdit(true);
  };

  const openEditIllustrationModel = (which: "seedream" | "zhipu") => {
    const modelKey = which === "seedream" ? "SEEDREAM_MODEL" : "ZHIPU_IMAGE_MODEL";
    const options = which === "seedream" ? SEEDREAM_MODEL_OPTIONS : ZHIPU_IMAGE_MODEL_OPTIONS;
    const fallback = which === "seedream" ? DEFAULT_SEEDREAM_MODEL : DEFAULT_ZHIPU_IMAGE_MODEL;
    const existing = settings.find((x) => x.key === modelKey);
    const live =
      which === "seedream"
        ? illustrationStatus?.seedream.model
        : illustrationStatus?.zhipuImage.model;
    const current = existing?.maskedValue || live || fallback;
    setEditProvider(which === "zhipu" ? "zhipu" : "deepseek");
    setEditKey(modelKey);
    setEditValue(current);
    setEditKind("model");
    setEditOptions(options);
    setCustomModel(current !== "" && !(options as readonly string[]).includes(current));
    setShowEdit(true);
  };

  const openAddIllustrationKey = (prefix: "VOLC_ARK_API_KEY" | "ZHIPU_IMAGE_API_KEY") => {
    const dbKeys = settings.filter((x) => x.key === prefix || x.key.startsWith(`${prefix}_`));
    const nextName = dbKeys.length === 0 ? prefix : `${prefix}_${dbKeys.length + 1}`;
    setEditProvider(prefix.startsWith("ZHIPU") ? "zhipu" : "deepseek");
    setEditKey(nextName);
    setEditValue("");
    setEditKind("secret");
    setEditOptions(null);
    setCustomModel(false);
    setShowEdit(true);
  };

  const openEditArkBase = () => {
    const existing = settings.find((x) => x.key === "VOLC_ARK_BASE_URL");
    const current = existing?.maskedValue
      || illustrationStatus?.seedream.baseUrl
      || DEFAULT_ARK_BASE_URL;
    setEditProvider("deepseek");
    setEditKey("VOLC_ARK_BASE_URL");
    setEditValue(current);
    setEditKind("model");
    setEditOptions([DEFAULT_ARK_BASE_URL]);
    setCustomModel(true);
    setShowEdit(true);
  };

  const openEditKey = (key: string) => {
    if (key === "SEEDREAM_MODEL") {
      openEditIllustrationModel("seedream");
      return;
    }
    if (key === "ZHIPU_IMAGE_MODEL") {
      openEditIllustrationModel("zhipu");
      return;
    }
    if (key === "VOLC_ARK_BASE_URL") {
      openEditArkBase();
      return;
    }
    const provider = PROVIDERS.find(
      (p) => key === p.apiKeyPrefix || key.startsWith(`${p.apiKeyPrefix}_`),
    );
    setEditProvider(provider?.provider ?? "deepseek");
    setEditKey(key);
    setEditValue("");
    setEditKind("secret");
    setEditOptions(null);
    setCustomModel(false);
    setShowEdit(true);
  };

  const handleSave = async () => {
    if (!editKey.trim()) { toast.error("Key 不能为空"); return; }
    if (!editValue.trim()) { toast.error("Value 不能为空"); return; }
    setSaving(true);
    try {
      const d = await saveAdminSetting(editKey.trim(), editValue.trim());
      if (d.ok) {
        toast.success(d.message || "已保存");
        setShowEdit(false);
        await load();
      } else {
        toast.error(d.error || "保存失败");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "网络错误");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const ok = await deleteAdminSetting(deleteTarget);
    if (ok) { toast.success("已删除"); setDeleteTarget(null); await load(); }
    else { toast.error("删除失败"); setDeleteTarget(null); }
  };

  const handleTest = async (provider: AiProviderKey, model?: string, apiKey?: string) => {
    setTesting(true);
    try {
      const r = await testAiConnection({ provider, model, apiKey });
      if (r.ok) toast.success(r.message || "连接正常");
      else toast.error(r.error || "连接失败");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "测试失败");
    } finally {
      setTesting(false);
    }
  };

  const handleTestIllustration = async (
    provider: "seedream" | "zhipu",
    opts?: { model?: string; apiKey?: string },
  ) => {
    setTesting(true);
    try {
      const r = await testIllustrationConnection({
        provider,
        model: opts?.model
          || (provider === "seedream"
            ? illustrationStatus?.seedream.model
            : illustrationStatus?.zhipuImage.model),
        apiKey: opts?.apiKey,
      });
      if (r.ok) toast.success(r.message || "连接正常");
      else toast.error(r.error || "连接失败");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "测试失败");
    } finally {
      setTesting(false);
    }
  };

  const handleSaveRoles = async () => {
    setSavingRoles(true);
    try {
      for (const { role } of ROLE_LABELS) {
        const d = await saveAdminSetting(`AGENT_ROLE_${role.toUpperCase()}`, roles[role]);
        if (!d.ok) { toast.error(d.error || `保存 ${role} 失败`); return; }
      }
      toast.success("角色映射已保存，立即生效");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSavingRoles(false);
    }
  };

  const handleSaveRuntime = async () => {
    const n = Number.parseInt(writingMaxConcurrent, 10);
    if (!Number.isFinite(n) || n < 1 || n > 32) {
      toast.error("写并发上限请填 1–32 的整数");
      return;
    }
    setSavingRuntime(true);
    try {
      const pairs: [string, string][] = [
        ["ENABLE_OA_AUTO_IMPORT", oaAutoImport ? "1" : "0"],
        ["WRITING_MAX_CONCURRENT", String(n)],
        ["AGENT_WRITE_AUTO_FIX", agentWriteAutoFix ? "1" : "0"],
        ["AGENT_PHASE_MODE", phaseMode],
        ["AGENT_PHASE_CARD", phaseCard ? "1" : "0"],
        ["AGENT_PHASE_DONE", phaseDone],
        ["AGENT_PHASE_ENFORCE", phaseEnforce.join(",")],
      ];
      for (const [key, value] of pairs) {
        const d = await saveAdminSetting(key, value);
        if (!d.ok) {
          toast.error(d.error || `保存 ${key} 失败`);
          return;
        }
      }
      toast.success("运行时开关已保存（写并发立即生效）");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSavingRuntime(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-[#6b7c72]" /></div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-[#122820]">系统设置</h2>
          <p className="text-sm text-[#6b7c72]">
            API Key 与模型名写入数据库，保存后立即生效（无需重启）
          </p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {PROVIDERS.map((p) => {
          const status = aiStatus?.providers.find((x) => x.provider === p.provider);
          const visionStatus = p.provider === "deepseek"
            ? aiStatus?.providers.find((x) => x.provider === "vision")
            : undefined;
          const dbKeys = settings.filter(
            (x) => x.key === p.apiKeyPrefix || x.key.startsWith(`${p.apiKeyPrefix}_`),
          );
          return (
            <AiProviderCard
              key={p.provider}
              config={p}
              status={status}
              visionStatus={visionStatus}
              dbKeys={dbKeys}
              testing={testing}
              onTest={() => void handleTest(p.provider, status?.model)}
              onEditModel={() => openEditModel(p)}
              onEditVisionModel={p.provider === "deepseek" ? openEditVisionModel : undefined}
              onAddKey={() => openAddKey(p)}
              onEditKey={openEditKey}
              onDeleteKey={setDeleteTarget}
            />
          );
        })}
      </div>

      <div>
        <h3 className="mb-2 text-sm font-medium text-[#122820]">机理示意模型</h3>
        <p className="mb-3 text-[10px] text-[#9aa8a0]">
          结构图仍走 Graphviz。观感候选：即梦 Seedream 主路径，智谱绘图备选。不占用 Writer/Verifier。保存后立即生效。
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <IllustrationSeedreamCard
            status={illustrationStatus?.seedream}
            dbKeys={settings.filter(
              (x) => x.key === "VOLC_ARK_API_KEY" || x.key.startsWith("VOLC_ARK_API_KEY_"),
            )}
            testing={testing}
            onTest={() => void handleTestIllustration("seedream")}
            onEditModel={() => openEditIllustrationModel("seedream")}
            onEditBase={openEditArkBase}
            onAddKey={() => openAddIllustrationKey("VOLC_ARK_API_KEY")}
            onEditKey={openEditKey}
            onDeleteKey={setDeleteTarget}
          />
          <IllustrationZhipuCard
            status={illustrationStatus?.zhipuImage}
            dbKeys={settings.filter(
              (x) => x.key === "ZHIPU_IMAGE_API_KEY" || x.key.startsWith("ZHIPU_IMAGE_API_KEY_"),
            )}
            testing={testing}
            onTest={() => void handleTestIllustration("zhipu")}
            onEditModel={() => openEditIllustrationModel("zhipu")}
            onAddKey={() => openAddIllustrationKey("ZHIPU_IMAGE_API_KEY")}
            onEditKey={openEditKey}
            onDeleteKey={setDeleteTarget}
          />
        </div>
      </div>

      <AdminRuntimeSwitchesPanel
        oaAutoImport={oaAutoImport}
        setOaAutoImport={setOaAutoImport}
        agentWriteAutoFix={agentWriteAutoFix}
        setAgentWriteAutoFix={setAgentWriteAutoFix}
        phaseCard={phaseCard}
        setPhaseCard={setPhaseCard}
        writingMaxConcurrent={writingMaxConcurrent}
        setWritingMaxConcurrent={setWritingMaxConcurrentUi}
        phaseMode={phaseMode}
        setPhaseMode={setPhaseMode}
        phaseDone={phaseDone}
        setPhaseDone={setPhaseDone}
        phaseEnforce={phaseEnforce}
        setPhaseEnforce={setPhaseEnforce}
        savingRuntime={savingRuntime}
        onSave={() => void handleSaveRuntime()}
      />

      <AdminRoleMappingPanel
        roles={roles}
        setRoles={setRoles}
        zhipuModel={aiStatus?.providers.find((item) => item.provider === "zhipu")?.model}
        savingRoles={savingRoles}
        onSave={() => void handleSaveRoles()}
      />

      <details className="rounded-xl border border-[#1a5632]/10 bg-white overflow-hidden">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm text-[#6b7c72] hover:bg-[#faf9f6] [&::-webkit-details-marker]:hidden">
          <span className="font-medium text-[#122820]">全部设置</span>
          <span className="ml-2 text-[11px] text-[#9aa8a0]">高级 · 自定义 Key（{settings.length}）</span>
        </summary>
        <table className="w-full border-t border-[#1a5632]/10 text-sm">
          <thead>
            <tr className="border-b border-[#1a5632]/10 bg-[#faf9f6] text-left text-[#6b7c72]">
              <th className="px-4 py-2.5 font-medium">Key</th>
              <th className="px-4 py-2.5 font-medium">Value</th>
              <th className="hidden px-4 py-2.5 font-medium sm:table-cell">更新时间</th>
              <th className="px-4 py-2.5 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {settings.map((s) => (
              <tr key={s.key} className="border-b border-[#1a5632]/5 hover:bg-[#1a5632]/[0.02]">
                <td className="px-4 py-2.5 font-mono text-xs text-[#122820]">{s.key}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-[#6b7c72]">{s.maskedValue}</td>
                <td className="hidden px-4 py-2.5 text-xs text-[#9aa8a0] sm:table-cell">
                  {new Date(s.updatedAt).toLocaleString("zh-CN")}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" className="h-7 w-7" title="重新设置" onClick={() => openEditKey(s.key)}>
                      <Key className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500" title="删除" onClick={() => setDeleteTarget(s.key)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
            {settings.length === 0 && (
              <tr>
                <td colSpan={4} className="py-12 text-center text-sm text-[#9aa8a0]">
                  暂无设置<br />
                  <span className="text-[10px]">点击上方卡片「添加 Key」或「配置模型」</span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </details>

      <Dialog open={showEdit} onOpenChange={setShowEdit}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editKind === "model" ? "配置模型" : "配置 API Key"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="text-xs">Key</Label>
              <Input className="h-9 text-sm font-mono" value={editKey} readOnly />
            </div>
            <div>
              <Label className="text-xs">Value</Label>
              {editKind === "model" && editOptions && editOptions.length > 0 ? (
                <div className="space-y-2">
                  <select
                    className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm font-mono"
                    value={customModel ? "__custom__" : editValue}
                    onChange={(e) => {
                      if (e.target.value === "__custom__") {
                        setCustomModel(true);
                        setEditValue("");
                      } else {
                        setCustomModel(false);
                        setEditValue(e.target.value);
                      }
                    }}
                  >
                    <option value="" disabled>选择模型</option>
                    {editOptions.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                    <option value="__custom__">自定义…</option>
                  </select>
                  {customModel && (
                    <Input
                      className="h-9 text-sm font-mono"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      placeholder="输入自定义模型 ID"
                      autoFocus
                    />
                  )}
                  <p className="text-[10px] text-[#9aa8a0]">从预设选择，或选「自定义」填写模型 ID</p>
                </div>
              ) : (
                <>
                  <Input
                    className="h-9 text-sm font-mono"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    placeholder="sk-..."
                    type="password"
                  />
                  <p className="text-[10px] text-[#9aa8a0] mt-1">加密存储，保存后立即生效</p>
                </>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" className="gap-1" disabled={testing}
              onClick={() => {
                const illustrationProvider =
                  editKey.startsWith("VOLC_ARK") || editKey === "SEEDREAM_MODEL"
                    ? "seedream" as const
                    : editKey.startsWith("ZHIPU_IMAGE")
                      ? "zhipu" as const
                      : null;
                if (illustrationProvider) {
                  void handleTestIllustration(illustrationProvider, {
                    model: editKey.endsWith("_MODEL") ? editValue.trim() || undefined : undefined,
                    apiKey: editKind === "secret" ? editValue.trim() || undefined : undefined,
                  });
                  return;
                }
                if (editKind === "model") {
                  void handleTest(editProvider, editValue.trim() || undefined);
                } else if (editValue.trim()) {
                  void handleTest(editProvider, undefined, editValue.trim());
                } else {
                  toast.info("填写 Key 后即可测试");
                }
              }}
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              测试
            </Button>
            <Button variant="outline" size="sm" onClick={() => setShowEdit(false)}>取消</Button>
            <Button size="sm" onClick={() => void handleSave()} disabled={saving}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "保存"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>确认删除</DialogTitle></DialogHeader>
          <p className="text-sm text-[#6b7c72]">
            删除 <code className="text-[#122820]">{deleteTarget}</code>？此操作不可恢复。
          </p>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>取消</Button>
            <Button variant="destructive" size="sm" onClick={() => void handleDelete()}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
