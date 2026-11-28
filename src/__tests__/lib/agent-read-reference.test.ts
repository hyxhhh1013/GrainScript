import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentContext } from "@/lib/agent/types";
import { formatToolObservationForLlm } from "@/lib/agent/session/observation-memory";

const mocks = vi.hoisted(() => ({
  findReferenceRowsLite: vi.fn(),
  getFullText: vi.fn(),
}));

vi.mock("@/lib/reference-rows", () => ({
  findReferenceRowsLite: mocks.findReferenceRowsLite,
}));

vi.mock("@/lib/rag", () => ({
  localRAG: {
    getFullText: mocks.getFullText,
  },
}));

import { readReferenceTool } from "@/lib/agent/tools/read-reference";

function makeCtx(): AgentContext {
  return {
    userId: "u1",
    projectId: "p1",
    sessionId: "s1",
    readingPack: [],
  } as unknown as AgentContext;
}

describe("readReferenceTool batch indices", () => {
  beforeEach(() => {
    mocks.findReferenceRowsLite.mockReset();
    mocks.getFullText.mockReset();
    mocks.findReferenceRowsLite.mockResolvedValue(
      Array.from({ length: 10 }, (_, i) => ({
        order: i,
        content: `Author ${i + 1} (2024). Biochar nitrogen study ${i + 1}.`,
        title: `Biochar nitrogen study ${i + 1}`,
        doi: `10.1000/test.${i + 1}`,
        abstract:
          i === 4
            ? ""
            : `This study investigates biochar-based nitrogen fertilizer release kinetics and carbon sequestration window in paper ${i + 1}, demonstrating significant mitigation of nitrate leaching over 120 days.`,
        openAccessUrl: null,
        externalSource: "openalex",
      })),
    );
  });

  it("reads multiple references in one call via indices array and records abstract reads", async () => {
    const ctx = makeCtx();
    const res = await readReferenceTool.execute({ indices: [1, 3, 5, 12] }, ctx);

    expect(res.error).toBeUndefined();
    expect(res.success).toBe(true);
    expect(mocks.findReferenceRowsLite).toHaveBeenCalledTimes(1);
    const data = res.data as {
      batch: boolean;
      count: number;
      withAbstractCount: number;
      missing: number[];
      references: Array<{ index: number; softGroundable: boolean }>;
    };
    expect(data.batch).toBe(true);
    expect(data.count).toBe(3);
    expect(data.withAbstractCount).toBe(2);
    expect(data.missing).toEqual([12]);
    expect(data.references.map((r) => r.index)).toEqual([1, 3, 5]);
    expect(ctx.readingPack).toEqual([
      { n: 1, depth: "abstract" },
      { n: 3, depth: "abstract" },
    ]);

    const formatted = formatToolObservationForLlm("read_reference", res);
    expect(formatted).toContain("[1] Biochar nitrogen study 1");
    expect(formatted).toContain("[3] Biochar nitrogen study 3");
    expect(formatted).toContain("[5] Biochar nitrogen study 5");
    expect(formatted).toContain("无摘要");
  });

  it("coerces range strings like '[2][4]–[6]' into deduplicated indices", async () => {
    const ctx = makeCtx();
    const res = await readReferenceTool.execute({ indices: "[2][4]–[6]" }, ctx);

    expect(res.error).toBeUndefined();
    expect(res.success).toBe(true);
    const data = res.data as { references: Array<{ index: number }> };
    expect(data.references.map((r) => r.index)).toEqual([2, 4, 5, 6]);
  });
});
