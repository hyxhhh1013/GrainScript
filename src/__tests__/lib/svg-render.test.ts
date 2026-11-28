import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  renderSvgToChartAssets,
  sanitizeScientificSvg,
} from "@/lib/agent/figures/svg-render";
import { getChartsDir } from "@/lib/charts-dir";

describe("sanitizeScientificSvg", () => {
  it("strips script/foreignObject/event handlers/external urls and normalizes attrs", () => {
    const dirty = `
      \`\`\`svg
      <svg viewBox="0 0 900 500" onload="alert(1)">
        <script>alert('xss')</script>
        <foreignObject width="100" height="100"><div>bad</div></foreignObject>
        <rect x="10" y="10" width="200" height="80" fill="url(https://evil.com/x)" onclick="evil()"/>
        <text x="50" y="50">10⁰ h 控释窗口</text>
      </svg>
      \`\`\`
    `;
    const res = sanitizeScientificSvg(dirty);
    expect(res.width).toBe(900);
    expect(res.height).toBe(500);
    expect(res.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(res.svg).toContain("Noto Sans CJK SC");
    expect(res.svg).not.toMatch(/<script/i);
    expect(res.svg).not.toMatch(/<foreignObject/i);
    expect(res.svg).not.toMatch(/\bon(?:load|click)\s*=/i);
    expect(res.svg).not.toContain("evil.com");
    expect(res.svg).toContain("100 h 控释窗口");
  });

  it("rejects empty or non-svg input", () => {
    expect(() => sanitizeScientificSvg("")).toThrow(/不能为空/);
    expect(() => sanitizeScientificSvg("<div>hello</div>")).toThrow(/<svg>/);
  });
});

describe("renderSvgToChartAssets", () => {
  it("renders valid SVG into both .svg and 2x .png files in charts dir", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 320">
      <rect width="600" height="320" fill="#F8FAFC"/>
      <rect x="40" y="40" width="520" height="240" rx="12" fill="#E0EEF8" stroke="#1B5E8A" stroke-width="2"/>
      <text x="300" y="165" text-anchor="middle" font-size="20" fill="#1B5E8A">控释窗口 vs 固碳窗口</text>
    </svg>`;
    const out = await renderSvgToChartAssets(svg);
    expect(out.imageUrl).toMatch(/^\/api\/charts\/.+\.png$/);
    expect(out.svgUrl).toMatch(/^\/api\/charts\/.+\.svg$/);
    expect(out.width).toBe(600);
    expect(out.height).toBe(320);

    const pngPath = path.join(getChartsDir(), out.fileName);
    const svgPath = path.join(getChartsDir(), out.fileName.replace(/\.png$/, ".svg"));
    expect(fs.existsSync(pngPath)).toBe(true);
    expect(fs.existsSync(svgPath)).toBe(true);
    expect(fs.statSync(pngPath).size).toBeGreaterThan(1000);

    fs.rmSync(pngPath, { force: true });
    fs.rmSync(svgPath, { force: true });
  });
});
