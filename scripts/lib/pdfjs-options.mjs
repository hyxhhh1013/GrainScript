import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

function resolvePdfjsAssetDir(subDir) {
  const dir = path.join(PROJECT_ROOT, "node_modules", "pdfjs-dist", subDir);
  if (!fs.existsSync(dir)) return undefined;
  return `${dir.replace(/\\/g, "/")}/`;
}

/**
 * 构建 pdfjs-dist v3 Node legacy 的 getDocument 参数：
 * 补齐 cMapUrl / cMapPacked / standardFontDataUrl，解决部分中文 CID 字体 PDF 抽成空或乱码。
 */
export function buildPdfJsDocumentParams(dataBuffer) {
  const cMapUrl = resolvePdfjsAssetDir("cmaps");
  const standardFontDataUrl = resolvePdfjsAssetDir("standard_fonts");
  return {
    data: dataBuffer,
    verbosity: 0,
    ...(cMapUrl ? { cMapUrl, cMapPacked: true } : {}),
    ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
  };
}

/**
 * 检查文件头前 1024 字节是否包含 "%PDF-"，拦截误下载的 HTML 错误页或 0B 损坏文件。
 */
export function isPdfHeaderValid(buf) {
  if (!buf || buf.length < 5) return false;
  const head = Buffer.from(buf.subarray(0, Math.min(buf.length, 1024))).toString("latin1");
  return head.includes("%PDF-");
}

let ocrToolStatusCache = null;

/** 检测本机是否同时具备 pdftoppm 与 tesseract（结果缓存，不重复探测） */
export function detectOcrTools() {
  if (ocrToolStatusCache !== null) return ocrToolStatusCache;
  try {
    execFileSync("pdftoppm", ["-v"], { stdio: "ignore", timeout: 5000 });
    execFileSync("tesseract", ["--version"], { stdio: "ignore", timeout: 5000 });
    ocrToolStatusCache = true;
  } catch {
    ocrToolStatusCache = false;
  }
  return ocrToolStatusCache;
}

/**
 * 可选 OCR 兜底（仅 --ocr-fallback 或 RAG_OCR_FALLBACK=1 时对扫描版 PDF 调用）。
 * 用 pdftoppm 渲染前 maxPages 页为 PNG，再调用 tesseract（chi_sim+eng）逐页提取文本。
 * 返回 [{ page, text }]；若未安装 pdftoppm/tesseract 或执行失败返回空数组。
 */
export function tryOcrFallbackPages(pdfPath, maxPages = 25) {
  if (!detectOcrTools()) return [];
  const cap = Math.max(1, Math.min(Number(maxPages) || 25, 60));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "grainscript-ocr-"));
  const prefix = path.join(tmpDir, "page");
  try {
    execFileSync(
      "pdftoppm",
      ["-png", "-r", "180", "-f", "1", "-l", String(cap), pdfPath, prefix],
      { stdio: "ignore", timeout: 120_000 },
    );
    const images = fs
      .readdirSync(tmpDir)
      .filter((f) => f.endsWith(".png"))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const pages = [];
    for (let i = 0; i < images.length; i++) {
      const imgPath = path.join(tmpDir, images[i]);
      try {
        const text = execFileSync(
          "tesseract",
          [imgPath, "stdout", "-l", "chi_sim+eng", "--psm", "6"],
          { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], timeout: 45_000 },
        ).trim();
        if (text) {
          pages.push({ page: i + 1, text });
        }
      } catch {
        /* 单页 OCR 失败继续下一页 */
      }
    }
    return pages;
  } catch {
    return [];
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
