import { describe, expect, it } from "vitest";
import { attachmentReadGap } from "@/lib/agent/attachment-read-gate";
import {
  collectOutlineCorrections,
  outlineIndicatorBlock,
} from "@/lib/agent/hitl/outline-measured";
import { buildOutlinePrompt } from "@/lib/prompts/outline";
import { analyzeData } from "@/services/data-analysis";
import { confirmCellLabel, confirmWidthWarning } from "@/lib/agent/hitl/data-confirm-view";

describe("attachment read gate", () => {
  const fileId = "file-1";

  it("rejects ingest until a read reaches the end, then ignores a later partial read", () => {
    const partial = {
      tool: "read_attachment",
      success: true,
      data: { fileId, offset: 0, text: "abcd", hasMore: true, nextOffset: 4, totalChars: 10 },
    };
    expect(attachmentReadGap([partial], fileId)).toContain("offset=4");
    expect(attachmentReadGap([], fileId)).toContain("还没读过");
    expect(attachmentReadGap([partial], "")).toBeNull();

    const done = {
      tool: "read_attachment",
      success: true,
      data: { fileId, offset: 4, text: "efghij", hasMore: false, nextOffset: null, totalChars: 10 },
    };
    const again = {
      tool: "read_attachment",
      success: true,
      data: { fileId, offset: 0, text: "abcd", hasMore: true, nextOffset: 4, totalChars: 10 },
    };
    expect(attachmentReadGap([partial, done, again], fileId)).toBeNull();
  });
});

describe("outline measured indicators", () => {
  it("keeps result topics inside ingested block names and prior corrections", () => {
    const corrections = collectOutlineCorrections([
      "【写作入口=data_ready】\n\n用户：请基于附件写",
      "【检查点】游离氨基酸和咖啡碱我没有做，只测了茶氨酸",
      "茶氨酸是用 HPLC 测的",
    ]);
    expect(corrections.some((line) => line.includes("没有做"))).toBe(true);
    expect(corrections.some((line) => line.includes("HPLC"))).toBe(true);
    const block = outlineIndicatorBlock(
      ["茶氨酸.xlsx", "茶多酚.xlsx", "茶氨酸.xlsx"],
      corrections,
    );
    const prompt = buildOutlinePrompt({
      title: "蓝光",
      researchDirection: "茶苗",
      language: "zh",
      contextText: "知识库里有咖啡碱",
      projectMode: "research",
      indicatorBlock: block,
    });
    expect(prompt).toContain("茶氨酸.xlsx");
    expect(prompt).toContain("茶多酚.xlsx");
    expect(prompt).toContain("没有做");
    expect(prompt).toContain("不得把里面的结果目录抄进来");
    expect(prompt.indexOf("【已入库测定指标】")).toBeGreaterThan(prompt.indexOf("知识库里有咖啡碱"));
  });
});

describe("blank cells are not zero", () => {
  it("drops an empty numeric cell from the mean", () => {
    const parsed = analyzeData(
      ["处理", "含量"],
      [["CK", ""], ["CK", "10"], ["T1", "12"]],
      "theanine.csv",
    );
    const stat = parsed.analysis.stats.find((item) => item.variable === "含量");
    expect(stat?.mean).toBe(11);
    const ck = stat?.groups?.find((group) => group.label === "CK");
    expect(ck?.n).toBe(1);
    expect(ck?.mean).toBe(10);
  });

  it("labels an empty confirm cell as blank and warns on a wide table", () => {
    expect(confirmCellLabel("")).toBe("空白");
    expect(confirmCellLabel("1.2")).toBe("1.2");
    expect(confirmCellLabel("…")).toBe("…");
    expect(confirmWidthWarning(20, 5)).toBeNull();
    expect(confirmWidthWarning(40, 6)).toContain("标准差");
  });
});
