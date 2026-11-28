/**
 * 任务里的项目摘要 → Agent 运行用的项目快照。
 * 正文、大纲、文献题录都没采集：用等长占位，保证按长度、数量判断的门禁与简报行为一致。
 */
import type { EvidenceClaim } from "@/contracts/data-source";
import type { AgentEntryModeId } from "@/contracts/paper-passport";
import type { AgentProjectSnapshot } from "@/lib/agent/project-loader";
import type { DecisionTask } from "@/lib/eval/decision-bench/types";

const OUTLINE_PLACEHOLDER_CAP = 6000;
const RECON_OUTLINE_CHARS = 800;
const RECON_SECTION_CHARS = 1200;
const CITATION_STYLES = ["gbt7714", "vancouver", "apa7", "ieee"] as const;
const ENTRY_MODES: readonly AgentEntryModeId[] = ["full", "outline_ready", "data_ready"];

function placeholder(label: string, chars: number): string {
  if (chars <= 0) return "";
  const unit = `【评测占位：${label}，线上共 ${chars} 字，正文未采集】`;
  const n = Math.min(chars, OUTLINE_PLACEHOLDER_CAP);
  return unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
}

function placeholderClaims(count: number): EvidenceClaim[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `D1-C${i + 1}`,
    sourceId: "D1",
    sourceType: "data",
    type: "comparison",
    text: "【评测占位】线上已确认的数据声明，数值未采集",
    values: {},
    variables: [],
    tolerance: 0.05,
  }));
}

function placeholderRefs(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `【评测占位】项目文献 ${i + 1}（题录未采集）`);
}

function citationStyle(raw: string | undefined): AgentProjectSnapshot["citationStyle"] {
  return CITATION_STYLES.find((s) => s === raw) ?? "gbt7714";
}

function entryMode(raw: string | null | undefined): AgentEntryModeId | null {
  return ENTRY_MODES.find((m) => m === raw) ?? null;
}

export function projectSnapshotForTask(task: DecisionTask): AgentProjectSnapshot | null {
  const { state, recon } = task.project;
  if (state) {
    return {
      title: state.title,
      mode: state.mode,
      language: state.language ?? "zh",
      template: "sci",
      citationStyle: citationStyle(state.citationStyle),
      researchDirection: state.researchDirection ?? "",
      outline: placeholder("大纲", state.outlineChars),
      references: placeholderRefs(state.references),
      dataClaims: placeholderClaims(state.dataClaims),
      currentPhase: state.currentPhase,
      hasWritingBlueprint: state.hasWritingBlueprint,
      hasArgumentBlueprint: state.hasArgumentBlueprint,
      sectionFills: state.sections.map((s) => ({
        key: s.key,
        chars: s.chars,
        ...(s.refNums ? { refNums: s.refNums } : {}),
      })),
      ...(state.blueprintWritingOrder ? { blueprintWritingOrder: state.blueprintWritingOrder } : {}),
      ...(state.nextWrite
        ? {
            nextWriteHint: {
              sectionKey: state.nextWriteKey ?? state.nextWrite,
              subsectionPath: state.nextWrite,
            },
          }
        : {}),
      hasPaperConfig: state.hasPaperConfig,
      agentEntryMode: entryMode(state.entryMode),
    };
  }
  if (!recon) return null;
  return {
    title: "（评测：旧会话未记录题目）",
    mode: "research",
    language: "zh",
    template: "sci",
    citationStyle: "gbt7714",
    researchDirection: "",
    outline: recon.hasOutline ? placeholder("大纲", RECON_OUTLINE_CHARS) : "",
    references: placeholderRefs(recon.references ?? 0),
    dataClaims: placeholderClaims(recon.claims === "some" ? 1 : 0),
    currentPhase: recon.phase ?? null,
    hasWritingBlueprint: Boolean(recon.hasBlueprint),
    hasArgumentBlueprint: false,
    sectionFills: recon.writtenSections.map((key) => ({ key, chars: RECON_SECTION_CHARS })),
    hasPaperConfig: true,
    agentEntryMode: null,
  };
}
