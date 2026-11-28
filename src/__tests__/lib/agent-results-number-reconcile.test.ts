import { describe, expect, it } from "vitest";
import type { EvidenceClaim } from "@/contracts/data-source";
import { reconcileResultsNumbers } from "@/lib/agent/writing/results-number-reconcile";

const claim34: EvidenceClaim = {
  id: "D1-C1",
  sourceId: "D1",
  sourceType: "data",
  type: "mean",
  text: "处理组均值 3.4",
  values: { mean: 3.4 },
  variables: ["yield"],
  tolerance: 5,
};

describe("reconcileResultsNumbers", () => {
  it("正文写 3.4 通过对账", () => {
    const r = reconcileResultsNumbers("产量为 3.4 g，见 [D1-C1]。", [claim34]);
    expect(r.ok).toBe(true);
  });

  it("正文写 9.9 拒写", () => {
    const r = reconcileResultsNumbers("产量高达 9.9 g。", [claim34]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.offenders.some((o) => o.raw === "9.9")).toBe(true);
      expect(r.message).toMatch(/9\.9/);
    }
  });

  it("约/数量级灰区不拦", () => {
    expect(reconcileResultsNumbers("产量约为 9.9 g。", [claim34]).ok).toBe(true);
    expect(reconcileResultsNumbers("数量级在 9.9 左右。", [claim34]).ok).toBe(true);
  });

  it("整数不拦（只拦精确小数）", () => {
    expect(reconcileResultsNumbers("共 12 个处理。", [claim34]).ok).toBe(true);
  });

  it("图/表号和 p 值不拦", () => {
    expect(reconcileResultsNumbers("见图 2.1 与表 3.2。", [claim34]).ok).toBe(true);
    expect(reconcileResultsNumbers("差异显著（p = 0.05）。", [claim34]).ok).toBe(true);
  });

  it("化学式系数、离子半径和小节号不拦", () => {
    expect(
      reconcileResultsNumbers("基质为 Ba0.79Al11O17。", [claim34]).ok,
    ).toBe(true);
    expect(
      reconcileResultsNumbers("Cr³⁺ 半径 0.535 Å（CN=6）。", [claim34]).ok,
    ).toBe(true);
    expect(
      reconcileResultsNumbers("3.1 Phase purity\n见（3.3）节。", [claim34]).ok,
    ).toBe(true);
  });

  it("带单位的一位小数仍要对上声明", () => {
    expect(reconcileResultsNumbers("产量为 3.4 g。", [claim34]).ok).toBe(true);
    const missed = reconcileResultsNumbers("产量为 9.9 g。", [claim34]);
    expect(missed.ok).toBe(false);
  });

  it("同一条声明内两数值的合法差值通过对账，无关捏造数仍拦", () => {
    const multiClaim: EvidenceClaim = {
      id: "D1-C2",
      sourceId: "D1",
      sourceType: "data",
      type: "trend",
      text: "产率由 46.8% 降至 34.2% 和 27.5%",
      values: { T300: 46.8, T500: 34.2, T700: 27.5 },
      variables: ["产率"],
      tolerance: 0.05,
    };
    expect(
      reconcileResultsNumbers(
        "产率由 46.8% 降至 34.2% 和 27.5%，两阶段分别下降 12.6 和 6.7 个百分点，总降幅 19.3 个百分点。",
        [multiClaim],
      ).ok,
    ).toBe(true);
    const fabricated = reconcileResultsNumbers(
      "产率由 46.8% 降至 34.2%，另测得对照为 55.1%。",
      [multiClaim],
    );
    expect(fabricated.ok).toBe(false);
  });

  it("文献引用分句中的文献数值不拦，但本试验自述仍须对账", () => {
    expect(
      reconcileResultsNumbers(
        "产量为 3.4 g。Yang 等报道 Co 负载体系气相 H2 产率达到 46.12% [4]。",
        [claim34],
      ).ok,
    ).toBe(true);
    const ownFake = reconcileResultsNumbers(
      "本试验测得产量为 9.9 g [1]。",
      [claim34],
    );
    expect(ownFake.ok).toBe(false);
  });
});
