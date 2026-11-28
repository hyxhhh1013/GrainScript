import { describe, expect, it } from "vitest";
import { stripDataClaimTags, stripInlineCitations } from "@/lib/abstract-utils";

describe("stripDataClaimTags / stripInlineCitations", () => {
  it("剥离单个与组合内部数据证据标签 [D1-C1]，保留正常文献引用 [1]", () => {
    const input =
      "产率由 46.8% 降至 27.5%（P < 0.01）[D1-C1]。全氮保留率降至 32.8% [D1-C1, D1-C3]，与前人报道一致 [3]。";
    expect(stripDataClaimTags(input)).toBe(
      "产率由 46.8% 降至 27.5%（P < 0.01）。全氮保留率降至 32.8%，与前人报道一致 [3]。",
    );
  });

  it("stripInlineCitations 同时剥离 [n] 与 [D1-C1]", () => {
    const input = "结果表明产率下降 [D1-C1]，趋势与既往研究一致 [1,2]。";
    expect(stripInlineCitations(input)).toBe("结果表明产率下降，趋势与既往研究一致。");
  });
});
