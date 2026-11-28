import { describe, expect, it } from "vitest";
import { encodeFigureSpecParam, type ProjectChartAsset } from "@/contracts/figure";
import {
  assetToCompositePanel,
  compositePanelCountError,
  placeCompositePanels,
  specToCompositePrefill,
} from "@/lib/composite-figure";

describe("placeCompositePanels", () => {
  it("两列时第二格可以占满一行", () => {
    expect(placeCompositePanels([1, 2, 1], 2)).toEqual([
      { row: 0, col: 0, span: 1 },
      { row: 1, col: 0, span: 2 },
      { row: 2, col: 0, span: 1 },
    ]);
  });

  it("单列时跨列无效", () => {
    expect(placeCompositePanels([2, 2], 1)).toEqual([
      { row: 0, col: 0, span: 1 },
      { row: 1, col: 0, span: 1 },
    ]);
  });
});

describe("assetToCompositePanel", () => {
  it("没有数据快照的图不能进组图", () => {
    const asset: ProjectChartAsset = {
      id: "a",
      figureId: "flow",
      caption: "流程",
      imageUrl: "/api/charts/a.png",
      createdAt: 1,
    };
    expect(assetToCompositePanel(asset)).toBeNull();
  });

  it("能从图表快照抽出 CSV 和轴标签", () => {
    const asset: ProjectChartAsset = {
      id: "b",
      figureId: "bar_grouped",
      caption: "产量",
      imageUrl: "/api/charts/b.png",
      createdAt: 1,
      figureSpecEnc: encodeFigureSpecParam({
        tool: "chart",
        caption: "产量",
        config: {
          type: "bar",
          title: "产量",
          x_label: "处理",
          y_label: "kg/ha",
          data: {
            labels: ["对照", "处理"],
            datasets: [{ label: "产量", data: [12, 15] }],
          },
        },
      }),
    };
    const panel = assetToCompositePanel(asset);
    expect(panel?.chartType).toBeTruthy();
    expect(panel?.csv).toContain("对照");
    expect(panel?.xLabel).toBe("处理");
    expect(panel?.yLabel).toBe("kg/ha");
  });
});

describe("compositePanelCountError", () => {
  it("限制 2 到 6 张", () => {
    expect(compositePanelCountError(1)).toMatch(/两张/);
    expect(compositePanelCountError(2)).toBeNull();
    expect(compositePanelCountError(7)).toMatch(/六张/);
  });
});

describe("specToCompositePrefill", () => {
  it("restores multi-panel composite config for /plot composite editor", () => {
    const restored = specToCompositePrefill({
      tool: "panel_multi",
      caption: "图4 多面板复合图",
      config: {
        title: "图4 多面板复合图",
        preset: "nature",
        cols: 2,
        panels: [
          {
            chartType: "bar_grouped",
            csv: "处理,产量,产量_sd\nCK,12,1\nA,15,0.8",
            title: "产量",
            xLabel: "处理",
            yLabel: "产量 (kg/ha)",
            span: 2,
          },
          {
            chartType: "stack_offset",
            csv: "2theta,S1,S2\n10,100,120\n20,300,250",
            title: "XRD",
            xLabel: "2θ (degree)",
            yLabel: "Intensity (a.u.)",
          },
        ],
      },
    });
    expect(restored).not.toBeNull();
    expect(restored?.preset).toBe("nature");
    expect(restored?.cols).toBe(2);
    expect(restored?.panels).toHaveLength(2);
    expect(restored?.panels[0]?.span).toBe(2);
    expect(restored?.panels[1]?.chartType).toBe("stack_offset");
  });
});
