/**
 * CSV/TSV → 图表 labels/datasets（服务端与客户端共用，勿依赖 React）
 * 逻辑对齐 hooks/use-chart-panel.parseTabularData 的主路径。
 */

export interface ChartTabularParsed {
  labels: string[];
  datasets: { label: string; data: number[]; errors?: number[] }[];
  forest?: {
    estimates: number[];
    ci_low: number[];
    ci_high: number[];
  };
}

const ERROR_SUFFIXES = ["_sd", "_sem", "_se", "_err", "_std", "_ci"];

function detectSep(firstLine: string): string {
  if (firstLine.includes("\t")) return "\t";
  if (firstLine.includes(";")) return ";";
  if (firstLine.includes("，")) return "，";
  return ",";
}

function parseForestTabular(text: string): ChartTabularParsed | null {
  const lines = text.split("\n").filter((l) => l.trim());
  if (lines.length < 2) return null;
  const sep = detectSep(lines[0]);
  const labels: string[] = [];
  const estimates: number[] = [];
  const ci_low: number[] = [];
  const ci_high: number[] = [];

  for (const line of lines.slice(1)) {
    const parts = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (parts.length < 4) continue;
    const est = parseFloat(parts[1]);
    const lo = parseFloat(parts[2]);
    const hi = parseFloat(parts[3]);
    if (Number.isNaN(est) || Number.isNaN(lo) || Number.isNaN(hi)) continue;
    labels.push(parts[0]);
    estimates.push(est);
    ci_low.push(lo);
    ci_high.push(hi);
  }
  if (labels.length === 0) return null;
  return { labels, datasets: [], forest: { estimates, ci_low, ci_high } };
}

function isLongXyHeaders(headers: string[]): boolean {
  if (headers.length !== 3) return false;
  const h0 = headers[0]!.toLowerCase();
  const h1 = headers[1]!.toLowerCase();
  const h2 = headers[2]!.toLowerCase();
  return (h0 === "series" || h0 === "曲线" || h0 === "样品") && h1 === "x" && h2 === "y";
}

function parseLongXyTabular(headers: string[], dataLines: string[], sep: string): ChartTabularParsed | null {
  const labels: string[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const line of dataLines) {
    const parts = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (parts.length < 3) continue;
    const x = parseFloat(parts[1]!);
    const y = parseFloat(parts[2]!);
    if (Number.isNaN(x) || Number.isNaN(y)) continue;
    labels.push(parts[0]!);
    xs.push(x);
    ys.push(y);
  }
  if (labels.length === 0) return null;
  return {
    labels,
    datasets: [
      { label: headers[1] || "x", data: xs },
      { label: headers[2] || "y", data: ys },
    ],
  };
}

/** 解析表格文本为图表回放数据；失败返回 null */
export function parseChartTabular(
  text: string,
  chartId?: string,
): ChartTabularParsed | null {
  if (chartId === "forest") return parseForestTabular(text);

  const lines = text.split("\n").filter((l) => l.trim());
  if (lines.length < 2) return null;

  const sep = detectSep(lines[0]);
  const headers = lines[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, ""));
  const dataLines = lines.slice(1).filter((l) => l.trim());

  if (isLongXyHeaders(headers)) {
    return parseLongXyTabular(headers, dataLines, sep);
  }

  const labels: string[] = [];
  const valueColIndices: number[] = [];
  const errorMap = new Map<number, number>();

  for (let ci = 1; ci < headers.length; ci++) {
    const h = headers[ci];
    const errSuffix = ERROR_SUFFIXES.find((s) => h.toLowerCase().endsWith(s));
    if (errSuffix) {
      const base = h.slice(0, -errSuffix.length);
      const baseIdx = headers.findIndex((x, i) => i > 0 && i !== ci && x === base);
      if (baseIdx > 0) errorMap.set(baseIdx, ci);
      continue;
    }
    valueColIndices.push(ci);
  }

  const columns: number[][] = valueColIndices.map(() => []);
  const errorColumns: (number[] | undefined)[] = valueColIndices.map(() => undefined);

  for (const line of dataLines) {
    const parts = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (parts.length < 2) continue;
    labels.push(parts[0]);
    valueColIndices.forEach((colIdx, vi) => {
      const v = parseFloat(parts[colIdx]);
      columns[vi].push(Number.isNaN(v) ? 0 : v);
      const errCol = errorMap.get(colIdx);
      if (errCol !== undefined) {
        if (!errorColumns[vi]) errorColumns[vi] = [];
        const e = parseFloat(parts[errCol]);
        errorColumns[vi]!.push(Number.isNaN(e) ? 0 : e);
      }
    });
  }

  if (labels.length === 0 || valueColIndices.length === 0) return null;

  return {
    labels,
    datasets: valueColIndices.map((colIdx, i) => ({
      label: headers[colIdx] || `系列${i + 1}`,
      data: columns[i],
      ...(errorColumns[i] ? { errors: errorColumns[i] } : {}),
    })),
  };
}
