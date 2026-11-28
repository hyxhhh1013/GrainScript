import { describe, expect, it } from "vitest";
import { buildDemoProjectPayload, buildDemoRagChunks, loadDemoAssets } from "../../../scripts/seed-demo.mjs";

describe("seed-demo assets & payload", () => {
  it("loads valid sample CSV and knowledge JSON", () => {
    const { knowledge, csvText } = loadDemoAssets();
    const lines = csvText.trim().split(/\r?\n/);
    expect(lines.length).toBe(16); // header + 15 experiment rows (5 temps x 3 replicates)
    expect(lines[0]).toContain("Temperature_C");
    expect(lines[0]).toContain("Cd_Adsorption_mg_g");
    expect(knowledge.papers.length).toBe(4);
  });

  it("produces RAG chunks compatible with rag.ts schema", () => {
    const { knowledge } = loadDemoAssets();
    const chunks = buildDemoRagChunks(knowledge);
    expect(chunks.length).toBeGreaterThanOrEqual(6);
    for (const chunk of chunks) {
      expect(typeof chunk.content).toBe("string");
      expect(chunk.content.trim().length).toBeGreaterThan(30);
      expect(chunk.metadata.source).toMatch(/\.pdf$/);
      expect(chunk.metadata.category).toBe(knowledge.category);
      expect(chunk.metadata.id).toContain("demo:");
    }
  });

  it("keeps all in-text citations within [1..N] bounds", () => {
    const { knowledge } = loadDemoAssets();
    const payload = buildDemoProjectPayload(knowledge);
    const maxRef = payload.references.length;
    expect(maxRef).toBe(4);

    for (const sec of payload.sections) {
      const matches = [...sec.content.matchAll(/\[([0-9,\s]+)\]/g)];
      expect(matches.length).toBeGreaterThan(0);
      for (const m of matches) {
        const nums = m[1]
          .split(",")
          .map((s: string) => Number(s.trim()))
          .filter((n: number) => Number.isFinite(n));
        for (const n of nums) {
          expect(n).toBeGreaterThanOrEqual(1);
          expect(n).toBeLessThanOrEqual(maxRef);
        }
      }
    }
  });
});
