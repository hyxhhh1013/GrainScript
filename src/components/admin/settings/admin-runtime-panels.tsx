"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Save, Settings2, Zap } from "lucide-react";
import type { AdminAiRoles, AiProviderKey } from "@/contracts/admin";
import { PHASE_TOOLSETS, type AgentPhaseId } from "@/contracts/agent-phase";

export type PhaseModeUi = "off" | "shadow" | "enforce";
export type PhaseDoneUi = "off" | "shadow" | "on";

export const PHASE_IDS = Object.keys(PHASE_TOOLSETS) as AgentPhaseId[];
const PHASE_LABEL: Record<AgentPhaseId, string> = {
  config: "配置",
  literature: "文献",
  outline: "大纲",
  draft: "起草",
  citation: "引用",
  abstract: "摘要",
  review: "审查",
  diagnose: "诊断",
};

const selectClass =
  "h-8 w-full rounded-md border border-[#1a5632]/15 bg-white px-2 text-xs text-[#122820]";

export const ROLE_LABELS: { role: keyof AdminAiRoles; label: string; desc: string }[] = [
  { role: "writer", label: "Writer（写作）", desc: "Agent / 写作管线主模型" },
  { role: "verifier", label: "Verifier（审查）", desc: "一致性 / 引用审查" },
  { role: "refiner", label: "Refiner（润色）", desc: "写作后润色" },
  { role: "planner", label: "Planner（规划）", desc: "厂商映射。决策卡跟智谱卡片上的当前模型" },
];

export function AdminRuntimeSwitchesPanel(props: {
  oaAutoImport: boolean;
  setOaAutoImport: (v: boolean) => void;
  agentWriteAutoFix: boolean;
  setAgentWriteAutoFix: (v: boolean) => void;
  phaseCard: boolean;
  setPhaseCard: (v: boolean) => void;
  writingMaxConcurrent: string;
  setWritingMaxConcurrent: (v: string) => void;
  phaseMode: PhaseModeUi;
  setPhaseMode: (v: PhaseModeUi) => void;
  phaseDone: PhaseDoneUi;
  setPhaseDone: (v: PhaseDoneUi) => void;
  phaseEnforce: AgentPhaseId[];
  setPhaseEnforce: (updater: (prev: AgentPhaseId[]) => AgentPhaseId[]) => void;
  savingRuntime: boolean;
  onSave: () => void;
}) {
  const {
    oaAutoImport,
    setOaAutoImport,
    agentWriteAutoFix,
    setAgentWriteAutoFix,
    phaseCard,
    setPhaseCard,
    writingMaxConcurrent,
    setWritingMaxConcurrent,
    phaseMode,
    setPhaseMode,
    phaseDone,
    setPhaseDone,
    phaseEnforce,
    setPhaseEnforce,
    savingRuntime,
    onSave,
  } = props;

  return (
    <div className="rounded-xl border border-[#1a5632]/10 bg-white p-4">
      <div className="flex items-center gap-2">
        <Zap className="h-4 w-4 text-[#1a5632]" />
        <h3 className="text-sm font-medium text-[#122820]">运行时开关</h3>
      </div>
      <p className="mt-1 mb-3 text-[10px] text-[#9aa8a0]">
        写入本机/当前环境的数据库，无需 SSH 改环境变量。写并发立即生效；状态卡下一轮 Agent 对话生效。
      </p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="flex items-start gap-2 rounded-lg bg-[#faf9f6] px-3 py-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={oaAutoImport}
            onChange={(e) => setOaAutoImport(e.target.checked)}
          />
          <span>
            <span className="font-medium text-[#122820]">OA 全文自动入库</span>
            <span className="mt-0.5 block text-[10px] text-[#9aa8a0]">外部开放获取文献抓到后自动进知识库</span>
          </span>
        </label>
        <label className="flex items-start gap-2 rounded-lg bg-[#faf9f6] px-3 py-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={agentWriteAutoFix}
            onChange={(e) => setAgentWriteAutoFix(e.target.checked)}
          />
          <span>
            <span className="font-medium text-[#122820]">Agent 写后自动核查修正</span>
            <span className="mt-0.5 block text-[10px] text-[#9aa8a0]">
              开着：结果/讨论/摘要/结论（研究型方法）写完审查再改；引言和综述只出初稿。关掉则全部只出初稿。错引等机器质检始终会跑。
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 rounded-lg bg-[#faf9f6] px-3 py-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={phaseCard}
            onChange={(e) => setPhaseCard(e.target.checked)}
          />
          <span>
            <span className="font-medium text-[#122820]">Agent 状态卡收口</span>
            <span className="mt-0.5 block text-[10px] text-[#9aa8a0]">每轮只喂一张【当前状态】，剥离历史旧催促。默认关，下一轮对话生效</span>
          </span>
        </label>
        <div className="rounded-lg bg-[#faf9f6] px-3 py-2 text-xs">
          <div className="font-medium text-[#122820]">扩写并发上限</div>
          <div className="mb-1 text-[10px] text-[#9aa8a0]">同时进行的扩写请求数（1–32）</div>
          <Input
            className="h-8 text-xs"
            value={writingMaxConcurrent}
            onChange={(e) => setWritingMaxConcurrent(e.target.value)}
            inputMode="numeric"
          />
        </div>
      </div>

      <details className="mt-3 rounded-lg border border-[#1a5632]/10 bg-[#faf9f6] px-3 py-2 text-xs">
        <summary className="cursor-pointer list-none font-medium text-[#6b7c72] [&::-webkit-details-marker]:hidden">
          实验性 / 预留阶段开关（当前指挥门禁已停用，仅存值备用）
        </summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <div>
            <div className="font-medium text-[#122820]">阶段模式（预留）</div>
            <div className="mb-1 text-[10px] text-[#9aa8a0]">指挥门禁已停用，目前仅落库记录配置值</div>
            <select
              className={selectClass}
              value={phaseMode}
              onChange={(e) => setPhaseMode(e.target.value as PhaseModeUi)}
            >
              <option value="off">关闭</option>
              <option value="shadow">影子记录（已停用）</option>
              <option value="enforce">强制（预留）</option>
            </select>
          </div>
          <div>
            <div className="font-medium text-[#122820]">完成条件（预留）</div>
            <div className="mb-1 text-[10px] text-[#9aa8a0]">shadow / on 目前只存值，尚未改停止判断</div>
            <select
              className={selectClass}
              value={phaseDone}
              onChange={(e) => setPhaseDone(e.target.value as PhaseDoneUi)}
            >
              <option value="off">关闭</option>
              <option value="shadow">影子（预留）</option>
              <option value="on">开启（预留）</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <div className="font-medium text-[#122820]">强制生效的阶段（预留）</div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {PHASE_IDS.map((id) => (
                <label key={id} className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={phaseEnforce.includes(id)}
                    onChange={(e) => {
                      setPhaseEnforce((prev) =>
                        e.target.checked
                          ? [...prev, id]
                          : prev.filter((item) => item !== id),
                      );
                    }}
                  />
                  {PHASE_LABEL[id]}
                </label>
              ))}
            </div>
          </div>
        </div>
      </details>

      <div className="mt-3">
        <Button size="sm" className="gap-1" onClick={onSave} disabled={savingRuntime}>
          {savingRuntime ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          保存开关
        </Button>
      </div>
    </div>
  );
}

export function AdminRoleMappingPanel(props: {
  roles: AdminAiRoles;
  setRoles: (updater: (prev: AdminAiRoles) => AdminAiRoles) => void;
  zhipuModel?: string;
  savingRoles: boolean;
  onSave: () => void;
}) {
  const { roles, setRoles, zhipuModel, savingRoles, onSave } = props;
  return (
    <div className="rounded-xl border border-[#1a5632]/10 bg-white p-4">
      <div className="flex items-center gap-2">
        <Settings2 className="h-4 w-4 text-[#1a5632]" />
        <h3 className="text-sm font-medium text-[#122820]">Agent 角色模型映射</h3>
      </div>
      <p className="mt-1 mb-3 text-[10px] text-[#9aa8a0]">
        写作与审查用不同厂商更稳。保存后立即生效。
      </p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {ROLE_LABELS.map(({ role, label, desc }) => (
          <div key={role} className="rounded-lg bg-[#faf9f6] px-3 py-2">
            <div className="text-xs font-medium text-[#122820]">{label}</div>
            <div className="mb-1 text-[10px] text-[#9aa8a0]">{desc}</div>
            <select
              className="h-8 w-full rounded-md border border-input bg-white px-2 text-xs"
              value={roles[role]}
              onChange={(e) => setRoles((prev) => ({ ...prev, [role]: e.target.value as AiProviderKey }))}
            >
              <option value="deepseek">DeepSeek</option>
              <option value="zhipu">智谱</option>
            </select>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-lg bg-[#faf9f6] px-3 py-2">
        <div className="text-xs font-medium text-[#122820]">决策卡模型</div>
        <div className="mt-1 text-[10px] text-[#9aa8a0]">
          跟上方智谱卡片的当前模型走{zhipuModel ? `（${zhipuModel}）` : ""}。在智谱卡片里点「配置模型」即可更换，可以填预设以外的模型名。写作仍走 DeepSeek。
        </div>
      </div>
      <div className="mt-3">
        <Button size="sm" className="gap-1" onClick={onSave} disabled={savingRoles}>
          {savingRoles ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          保存映射
        </Button>
      </div>
    </div>
  );
}
