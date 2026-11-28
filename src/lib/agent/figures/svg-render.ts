/**
 * 声明式科研 SVG 净化与高分渲染器（零代码执行风险，直接输出原生 SVG + 2× Retina PNG）。
 *
 * 用于 `draft_mechanism_figure(kind="custom_svg")`：
 * 模型针对论文具体科学隐喻（对数时间轴、生物炭孔隙-根系、耦合曲线等）直出 SVG，
 * 服务端严格剥离脚本/外链并经 `@napi-rs/canvas` 转存高清 PNG，复用 `read_figure` 视觉质检闭环。
 */

import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { ensureChartsDir } from "@/lib/charts-dir";

export interface SanitizedSvgResult {
  svg: string;
  width: number;
  height: number;
}

export interface RenderSvgAssetResult {
  imageUrl: string;
  svgUrl: string;
  fileName: string;
  width: number;
  height: number;
}

const DEFAULT_WIDTH = 1100;
const DEFAULT_HEIGHT = 660;
const MIN_WIDTH = 480;
const MAX_WIDTH = 2000;
const MIN_HEIGHT = 280;
const MAX_HEIGHT = 1600;
const MAX_SVG_BYTES = 180_000;

const CJK_SAFE_FONT =
  "Noto Sans CJK SC, Microsoft YaHei, PingFang SC, Helvetica, Arial, sans-serif";

/** 将部分在无衬线中文字体中容易缺字的上标字符替换为普通字符，避免渲染豆腐块 */
const SUPERSCRIPT_FALLBACK: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁻": "-",
  "⁺": "+",
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function parseSvgDimensions(openTag: string): { width: number; height: number } {
  const vbMatch = openTag.match(
    /viewBox\s*=\s*["']\s*[-+]?\d*\.?\d+[\s,]+[-+]?\d*\.?\d+[\s,]+(\d*\.?\d+)[\s,]+(\d*\.?\d+)\s*["']/i,
  );
  if (vbMatch) {
    const w = Number(vbMatch[1]);
    const h = Number(vbMatch[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return {
        width: clamp(w, MIN_WIDTH, MAX_WIDTH),
        height: clamp(h, MIN_HEIGHT, MAX_HEIGHT),
      };
    }
  }
  const wMatch = openTag.match(/\bwidth\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);
  const hMatch = openTag.match(/\bheight\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);
  const w = wMatch ? Number(wMatch[1]) : DEFAULT_WIDTH;
  const h = hMatch ? Number(hMatch[1]) : DEFAULT_HEIGHT;
  return {
    width: clamp(Number.isFinite(w) && w > 0 ? w : DEFAULT_WIDTH, MIN_WIDTH, MAX_WIDTH),
    height: clamp(Number.isFinite(h) && h > 0 ? h : DEFAULT_HEIGHT, MIN_HEIGHT, MAX_HEIGHT),
  };
}

/**
 * 提取并安全净化 LLM 生成的 `<svg>`：
 * - 拒绝/剥离 `<script>`、`<foreignObject>`、`<iframe>`、`<object>`、`<embed>`、`on*` 事件与外链 URL
 * - 补齐 `xmlns`、`viewBox`、`width`、`height` 与 CJK 安全字体栈
 */
export function sanitizeScientificSvg(raw: string): SanitizedSvgResult {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) {
    throw new Error("svgCode 不能为空");
  }
  if (Buffer.byteLength(trimmed, "utf-8") > MAX_SVG_BYTES) {
    throw new Error("svgCode 超过 180KB 限制，请精简路径节点");
  }

  const start = trimmed.search(/<svg\b/i);
  const endMatch = trimmed.match(/<\/svg\s*>/i);
  if (start < 0 || !endMatch || endMatch.index == null) {
    throw new Error("svgCode 必须包含完整的 <svg>...</svg> 标签");
  }
  let svg = trimmed.slice(start, endMatch.index + endMatch[0].length);

  // 剥离危险标签块
  svg = svg
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, "")
    .replace(/<(?:iframe|object|embed|audio|video)\b[\s\S]*?(?:<\/(?:iframe|object|embed|audio|video)\s*>|\/>)/gi, "");

  // 剥离事件处理器与外链/危险协议
  svg = svg
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\b(?:xlink:)?href\s*=\s*["']\s*(?:https?:|javascript:|data:text\/html)[^"']*["']/gi, "")
    .replace(/url\(\s*["']?\s*(?:https?:|javascript:|data:)[^)]*\)/gi, "none");

  // 确保有非空绘图元素
  if (!/<(?:rect|circle|ellipse|path|line|polygon|polyline|text)\b/i.test(svg)) {
    throw new Error("svgCode 缺少有效图形元素（rect/path/text 等）");
  }

  const openEnd = svg.indexOf(">");
  if (openEnd < 0) {
    throw new Error("svgCode 根标签格式异常");
  }
  let openTag = svg.slice(0, openEnd + 1);
  const body = svg.slice(openEnd + 1);

  const { width, height } = parseSvgDimensions(openTag);

  if (!/\bxmlns\s*=/i.test(openTag)) {
    openTag = openTag.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bviewBox\s*=/i.test(openTag)) {
    openTag = openTag.replace(/>$/, ` viewBox="0 0 ${width} ${height}">`);
  }
  if (!/\bwidth\s*=/i.test(openTag)) {
    openTag = openTag.replace(/>$/, ` width="${width}">`);
  }
  if (!/\bheight\s*=/i.test(openTag)) {
    openTag = openTag.replace(/>$/, ` height="${height}">`);
  }
  if (!/\bfont-family\s*=/i.test(openTag)) {
    openTag = openTag.replace(/>$/, ` font-family="${CJK_SAFE_FONT}">`);
  }

  // 把容易在系统字体中缺字的上标符号替换为普通数字（仅当未包在 tspan 内时作为兜底）
  const safeBody = body.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (ch) => SUPERSCRIPT_FALLBACK[ch] ?? ch);

  return {
    svg: `${openTag}${safeBody}`,
    width,
    height,
  };
}

/**
 * 将净化后的 SVG 同时写入原生 `.svg` 与 2× Retina `.png` 到 `data/charts/`。
 */
export async function renderSvgToChartAssets(
  rawSvg: string,
  scale = 2,
): Promise<RenderSvgAssetResult> {
  const { svg, width, height } = sanitizeScientificSvg(rawSvg);
  const chartsDir = ensureChartsDir();

  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const img = await loadImage(Buffer.from(svg, "utf-8"));

  const outW = Math.min(Math.round(width * scale), 3600);
  const outH = Math.min(Math.round(height * scale), 3000);
  const canvas = createCanvas(outW, outH);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(img, 0, 0, outW, outH);

  const id = randomUUID();
  const pngName = `${id}.png`;
  const svgName = `${id}.svg`;
  fs.writeFileSync(path.join(chartsDir, svgName), svg, "utf-8");
  fs.writeFileSync(path.join(chartsDir, pngName), canvas.toBuffer("image/png"));

  return {
    imageUrl: `/api/charts/${pngName}`,
    svgUrl: `/api/charts/${svgName}`,
    fileName: pngName,
    width,
    height,
  };
}
