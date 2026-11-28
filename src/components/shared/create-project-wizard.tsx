"use client";

import { useState } from "react";
import { VenueJournalField } from "@/components/shared/venue-journal-field";
import { useVenueAlign } from "@/hooks/use-venue-align";
import {
  CHART_PRESET_OPTIONS,
  TEMPLATE_CITATION_MAP,
  TEMPLATE_OPTIONS,
  isPaperTemplateId,
  type ChartPresetId,
  type PaperTemplateId,
} from "@/lib/venues/registry";
import { BookOpen, FlaskConical, Loader2, ChevronRight, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  getDefaultProjectTitle,
  WRITING_MODES,
  type ProjectWritingMode,
} from "@/contracts/writing-mode";
import type { ProjectLanguage } from "@/contracts/project";
import type { AgentEntryModeId } from "@/contracts/paper-passport";
import {
  buildConfigFromWizard,
  createProjectWithHandoff,
} from "@/services/project-handoff";
import { AGENT_ENTRY_MODES } from "@/lib/agent/entry-mode";
import { DIALOG_FORM } from "@/components/ui/dialog-sizes";
import { toast } from "sonner";

const WORD_COUNT_PRESETS = [
  { value: "4000-6000", label: "4,000–6,000 字" },
  { value: "6000-8000", label: "6,000–8,000 字" },
  { value: "8000-12000", label: "8,000–12,000 字" },
  { value: "12000-20000", label: "12,000–20,000 字" },
];

const CITATION_STYLES = [
  { value: "gbt7714", label: "GB/T 7714" },
  { value: "apa7", label: "APA 7.0" },
  { value: "vancouver", label: "Vancouver" },
  { value: "ieee", label: "IEEE" },
] as const;

interface CreateProjectWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (projectId: string) => void;
}

type WizardStep = 1 | 2;

export function CreateProjectWizard({
  open,
  onOpenChange,
  onCreated,
}: CreateProjectWizardProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [busy, setBusy] = useState(false);

  const [mode, setMode] = useState<ProjectWritingMode>("review");
  const [language, setLanguage] = useState<ProjectLanguage>("zh");
  const [title, setTitle] = useState("");
  const [targetJournal, setTargetJournal] = useState("");
  const [wordCount, setWordCount] = useState("8000-12000");
  const [citationStyle, setCitationStyle] =
    useState<(typeof CITATION_STYLES)[number]["value"]>("gbt7714");
  const [template, setTemplate] = useState<PaperTemplateId>("sci");
  const [chartPreset, setChartPreset] = useState<ChartPresetId>("nature");
  const [entryMode, setEntryMode] = useState<AgentEntryModeId | null>("full");
  const venue = useVenueAlign();

  const reset = () => {
    setStep(1);
    setMode("review");
    setLanguage("zh");
    setTitle("");
    setTargetJournal("");
    setWordCount("8000-12000");
    setCitationStyle("gbt7714");
    setTemplate("sci");
    setChartPreset("nature");
    setEntryMode("full");
    venue.clear();
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const paperTitle = title.trim() || getDefaultProjectTitle(mode);

  const handleCreate = async () => {
    setBusy(true);
    try {
      const config = buildConfigFromWizard(
        paperTitle,
        mode,
        language,
        targetJournal,
        wordCount,
        citationStyle,
        entryMode ?? undefined,
        template,
        chartPreset,
      );

      // 创建即进工作台：文献不再强制在向导里导入，随时可在工作台「文献」栏补充
      const { projectId: id } = await createProjectWithHandoff({
        config,
        references: [],
      });
      toast.success("项目已创建，文献可随时在工作台导入");
      handleOpenChange(false);
      onCreated(id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "创建失败");
    } finally {
      setBusy(false);
    }
  };

  const stepLabels = ["类型", "配置与入口"];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={cn(DIALOG_FORM, "flex max-h-[90vh] flex-col gap-0 overflow-hidden bg-white p-0")}>
        <DialogHeader className="shrink-0 border-b border-border/70 bg-white px-6 pt-5 pb-4 pr-14">
          <DialogTitle className="text-[16px] font-semibold text-foreground">新建论文项目</DialogTitle>
          <DialogDescription className="mt-0.5 text-[12px] text-muted-foreground">
            一次填完基础配置与写作入口，进入工作台后 Agent 按入口推进；参考文献可随时在工作台「文献」栏导入
          </DialogDescription>
          <div className="flex gap-1.5 pt-2">
            {stepLabels.map((label, i) => (
              <span
                key={label}
                className={cn(
                  "rounded-md border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors",
                  step === i + 1
                    ? "border-border/80 bg-muted text-foreground"
                    : "border-transparent bg-muted/40 text-muted-foreground",
                )}
              >
                {i + 1}. {label}
              </span>
            ))}
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto bg-muted/20 px-6 py-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {(["review", "research"] as const).map((id) => {
                  const meta = WRITING_MODES[id];
                  const Icon = id === "review" ? BookOpen : FlaskConical;
                  const selected = mode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setMode(id)}
                      className={cn(
                        "rounded-xl border bg-white p-3.5 text-left transition-all",
                        selected
                          ? "border-foreground/30 shadow-2xs ring-1 ring-foreground/15"
                          : "border-border/70 hover:bg-muted/30",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <Icon className={cn("h-4 w-4", selected ? "text-foreground" : "text-muted-foreground")} />
                        <span className="text-sm font-semibold text-foreground">{meta.label}</span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground line-clamp-2">{meta.description}</p>
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2 rounded-xl border border-border/80 bg-white p-4 shadow-2xs">
                <div>
                  <Label className="text-xs">正文语言</Label>
                  <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                    大纲和各节要点用中文确认。这里只决定批准之后的正文、图题和坐标轴。
                  </p>
                </div>
                <div className="flex h-9 rounded-lg bg-muted p-0.5">
                  {(["zh", "en"] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      className={cn(
                        "flex-1 rounded-md text-xs font-medium transition-all",
                        language === lang
                          ? "bg-white text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                      onClick={() => { venue.mark("language"); setLanguage(lang); }}
                    >
                      {lang === "zh" ? "中文" : "English"}
                    </button>
                  ))}
                </div>
                <div className="pt-2">
                  <Label htmlFor="wiz-title" className="text-xs">论文题目</Label>
                  <Input
                    id="wiz-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={getDefaultProjectTitle(mode)}
                    className="mt-1.5 h-9 text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-2.5 rounded-xl border border-border/80 bg-white p-4 shadow-2xs">
                <div>
                  <Label className="text-xs">写作入口（Agent 怎么开局）</Label>
                  <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                    对应常用科研写作场景；可之后在「项目设置」或 Agent「改论文信息」里调整
                  </p>
                </div>
                <div className="grid gap-2">
                  {AGENT_ENTRY_MODES.map((m) => {
                    const selected = entryMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setEntryMode(m.id)}
                        className={cn(
                          "rounded-lg border px-3 py-2.5 text-left transition-all",
                          selected
                            ? "border-foreground/30 bg-muted/35 shadow-2xs ring-1 ring-foreground/15"
                            : "border-border/70 bg-white hover:bg-muted/25",
                        )}
                      >
                        <p className="text-xs font-semibold text-foreground">{m.label}</p>
                        <p className="mt-0.5 text-[10.5px] text-muted-foreground">{m.hint}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3.5 rounded-xl border border-border/80 bg-white p-4 shadow-2xs sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs">目标期刊（可选）</Label>
                  <VenueJournalField
                    id="wiz-journal"
                    className="h-8 text-xs"
                    value={targetJournal}
                    placeholder="如 Applied Soil Ecology"
                    onChange={(value) => {
                      setTargetJournal(value);
                      const next = venue.align(
                        { language, template, citationStyle, chartPreset },
                        value,
                      );
                      setLanguage(next.language);
                      if (isPaperTemplateId(next.template)) setTemplate(next.template);
                      setCitationStyle(next.citationStyle);
                      setChartPreset(next.chartPreset);
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">目标字数</Label>
                  <Select value={wordCount} onValueChange={(v) => v && setWordCount(v)}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {WORD_COUNT_PRESETS.map((p) => (
                        <SelectItem key={p.value} value={p.value} className="text-xs">{p.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">引用格式</Label>
                  <Select
                    value={citationStyle}
                    onValueChange={(v) => {
                      if (!v) return;
                      venue.mark("citationStyle");
                      setCitationStyle(v as typeof citationStyle);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {CITATION_STYLES.map((s) => (
                        <SelectItem key={s.value} value={s.value} className="text-xs">{s.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">期刊格式模板</Label>
                  <Select
                    value={template}
                    onValueChange={(val) => {
                      if (!val || !isPaperTemplateId(val)) return;
                      venue.mark("template");
                      venue.mark("citationStyle");
                      setTemplate(val);
                      setCitationStyle(TEMPLATE_CITATION_MAP[val]);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {TEMPLATE_OPTIONS.map((item) => (
                        <SelectItem key={item.value} value={item.value} className="text-xs">{item.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">图表预设</Label>
                  <Select
                    value={chartPreset}
                    onValueChange={(val) => {
                      if (val !== "nature" && val !== "agr_journal" && val !== "print_bw") return;
                      venue.mark("chartPreset");
                      setChartPreset(val);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {CHART_PRESET_OPTIONS.map((item) => (
                        <SelectItem key={item.value} value={item.value} className="text-xs">{item.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 gap-2 border-t border-border/70 bg-white px-6 py-3.5">
          {step > 1 && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setStep((step - 1) as WizardStep)}>
              <ChevronLeft className="h-3.5 w-3.5 mr-1" /> 上一步
            </Button>
          )}
          <Button variant="outline" size="sm" disabled={busy} onClick={() => handleOpenChange(false)}>
            取消
          </Button>
          {step === 1 && (
            <Button size="sm" onClick={() => setStep(2)}>
              下一步 <ChevronRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          )}
          {step === 2 && (
            <Button size="sm" disabled={busy} onClick={() => void handleCreate()}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              创建并进入工作台
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
