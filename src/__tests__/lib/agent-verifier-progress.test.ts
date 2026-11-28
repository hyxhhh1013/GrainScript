import { describe, expect, it } from "vitest";
import {
  findVerificationProgressMarkers,
  stripProgressMarkers,
  computeCleanEmission,
  extractVerifierSourceExcerpt,
} from "@/app/api/writing/pipeline/verifier";

describe("verifier 进度标记解析", () => {
  it("解析全部 〔进度 n/N〕 标记", () => {
    expect(findVerificationProgressMarkers("〔进度 1/15〕引用[1]〔进度 2/15〕")).toEqual([
      { checked: 1, total: 15 },
      { checked: 2, total: 15 },
    ]);
  });

  it("无标记返回空数组", () => {
    expect(findVerificationProgressMarkers("引用[1]有据")).toEqual([]);
  });

  it("跨 chunk 拼接后累积文本可识别完整标记", () => {
    expect(findVerificationProgressMarkers("…〔进度 1/1")).toEqual([]);
    expect(findVerificationProgressMarkers("…〔进度 1/15〕…")).toEqual([{ checked: 1, total: 15 }]);
  });

  it("strip 移除所有标记", () => {
    expect(stripProgressMarkers("〔进度 1/15〕\n〔进度 2/15〕\n{json}")).toBe("\n\n{json}");
  });

  it("computeCleanEmission 暂存未完成标记尾部", () => {
    expect(computeCleanEmission("...text 〔进度 1/", 0)).toEqual({ delta: "...text ", nextEmitted: 8 });
    expect(computeCleanEmission("...text more", 8)).toEqual({ delta: "more", nextEmitted: 12 });
  });

  it("computeCleanEmission 完整标记已剥离，正常发射", () => {
    expect(computeCleanEmission("text more", 0)).toEqual({ delta: "text more", nextEmitted: 9 });
  });
});

describe("extractVerifierSourceExcerpt", () => {
  it("strips trailing References section and extracts body passages matching cited sentence", () => {
    const intro = "Abstract: Biochar pyrolysis and heavy metal immobilization in acidic paddy soils. ".repeat(12);
    const filler = "General experimental setup and soil sampling locations in southern China. ".repeat(25);
    const targetBody =
      "Key result: At 500 C pyrolysis temperature, rice straw biochar reduced available cadmium (Cd) by 46.8% and increased soil pH by 0.72 units. ";
    const moreFiller = "Additional characterization of pore structure and FTIR spectra across treatments. ".repeat(20);
    const refs = "\nReferences\n" + "[1] Smith et al. 2019. Journal of Soil Science.\n".repeat(40);
    const fullText = intro + filler + targetBody + moreFiller + refs;

    const draft = "已有研究表明，500 C 制备的水稻秸秆生物炭可使土壤有效态 cadmium 降低 46.8%[1]。";
    const excerpt = extractVerifierSourceExcerpt(fullText, draft, 1, 2000);

    expect(excerpt).toContain("46.8%");
    expect(excerpt).not.toContain("Smith et al. 2019");
    expect(excerpt.length).toBeLessThanOrEqual(2100);
  });
});
