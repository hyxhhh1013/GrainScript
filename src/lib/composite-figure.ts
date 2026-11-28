/**
 * 数据组图：从已有图表快照抽出 CSV，排成 a/b/c 网格。
 * 示意图没有数据快照，不能进这张组图。
 */

import {
  decodeFigureSpecParam,
  figureSpecToPrefill,
  type ProjectChartAsset,
} from "@/contracts/figure";

export interface CompositePanelDraft {
  key: string;
  assetId: string;
  sourceCaption: string;
  chartType: string;
  csv: string;
  title: string;
  xLabel: string;
  yLabel: string;
  yMin: string;
  yMax: string;
  showLegend: boolean;
  palette: "" | "nature" | "agr" | "tol";
  span: 1 | 2;
}

export interface CompositeSlot {
  row: number;
  col: number;
  span: 1 | 2;
}

export function assetToCompositePanel(
  asset: ProjectChartAsset,
): CompositePanelDraft | null {
  if (!asset.figureSpecEnc) return null;
  const spec = decodeFigureSpecParam(asset.figureSpecEnc);
  if (!spec) return null;
  const prefill = figureSpecToPrefill(spec);
  const csv = prefill?.pasteText?.trim() ?? "";
  const chartType = prefill?.figureId?.trim() ?? "";
  if (!csv || !chartType) return null;
  return {
    key: asset.id,
    assetId: asset.id,
    sourceCaption: asset.caption || prefill?.title || chartType,
    chartType,
    csv,
    title: prefill?.title ?? "",
    xLabel: prefill?.xLabel ?? "",
    yLabel: prefill?.yLabel ?? "",
    yMin: "",
    yMax: "",
    showLegend: true,
    palette: "",
    span: 1,
  };
}

export function specToCompositePrefill(
  spec: { tool: string; caption: string; config: Record<string, unknown> },
): {
  title: string;
  preset: "nature" | "agr_journal" | "print_bw";
  cols: 1 | 2 | 3;
  panels: CompositePanelDraft[];
} | null {
  if (spec.tool !== "panel_multi") return null;
  const cfg = spec.config;
  const rawPanels = cfg.panels;
  if (!Array.isArray(rawPanels) || rawPanels.length === 0) return null;
  const panels: CompositePanelDraft[] = [];
  rawPanels.forEach((p, idx) => {
    if (!p || typeof p !== "object") return;
    const item = p as Record<string, unknown>;
    const csv = String(item.csv ?? "").trim();
    const chartType = String(item.chartType ?? item.chart_type ?? "bar_grouped").trim();
    if (!csv || !chartType) return;
    const title = String(item.title ?? "").trim();
    const paletteRaw = String(item.palette ?? "").trim();
    const palette: "" | "nature" | "agr" | "tol" =
      paletteRaw === "nature" || paletteRaw === "agr" || paletteRaw === "tol" ? paletteRaw : "";
    panels.push({
      key: `replay-${idx}`,
      assetId: `replay-${idx}`,
      sourceCaption: title || `面板 (${String.fromCharCode(97 + idx)}) · ${chartType}`,
      chartType,
      csv,
      title,
      xLabel: String(item.xLabel ?? item.x_label ?? ""),
      yLabel: String(item.yLabel ?? item.y_label ?? ""),
      yMin: String(item.yMin ?? item.y_min ?? ""),
      yMax: String(item.yMax ?? item.y_max ?? ""),
      showLegend: item.showLegend !== false && item.show_legend !== false,
      palette,
      span: item.span === 2 || item.span === "2" ? 2 : 1,
    });
  });
  if (panels.length === 0) return null;
  const presetRaw = String(cfg.preset ?? "agr_journal");
  const preset: "nature" | "agr_journal" | "print_bw" =
    presetRaw === "nature" || presetRaw === "print_bw" ? presetRaw : "agr_journal";
  const colsNum = Number(cfg.cols);
  const cols: 1 | 2 | 3 = colsNum === 1 || colsNum === 3 ? colsNum : 2;
  return {
    title: String(cfg.title ?? spec.caption ?? "组图"),
    preset,
    cols,
    panels,
  };
}

export function compositePanelCountError(count: number): string | null {
  if (count < 2) return "组图至少两张";
  if (count > 6) return "组图最多六张";
  return null;
}

/** 与 scripts/charts/panel_multi.py 的摆放一致。 */
export function placeCompositePanels(
  spans: readonly (1 | 2)[],
  cols: number,
): CompositeSlot[] {
  const width = cols < 1 ? 1 : cols > 3 ? 3 : cols;
  const slots: CompositeSlot[] = [];
  let row = 0;
  let col = 0;
  for (const raw of spans) {
    const span: 1 | 2 = width >= 2 && raw === 2 ? 2 : 1;
    if (col + span > width) {
      row += 1;
      col = 0;
    }
    slots.push({ row, col, span });
    col += span;
    if (col >= width) {
      row += 1;
      col = 0;
    }
  }
  return slots;
}
