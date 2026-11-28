import { describe, expect, it } from "vitest";
import {
  citeYear,
  cleanLatexSnippet,
  cleanPdfChunkText,
  extractClickedSentence,
  groupCiteContextsBySection,
  highlightEvidenceSentences,
  isMostlyEnglish,
  isSnippetOverlapping,
  parseCiteMeta,
  parseFullTextParagraphs,
  rankFullTextChunks,
  shortCiteTitle,
  splitAbstractSentences,
} from "@/lib/cite-inspect";

describe("cite-inspect helpers", () => {
  it("prefers API title over the raw bibliography string", () => {
    expect(
      shortCiteTitle("Zhu et al. Long citation[J]. Frontiers, 2024.", "Optimizing tobacco quality"),
    ).toBe("Optimizing tobacco quality");
  });

  it("pulls the article title from a GB/T style citation", () => {
    expect(
      shortCiteTitle(
        "Ruixuan Zhu et al. Optimizing tobacco quality and yield[J]. Frontiers in Plant Science, 2024.",
      ),
    ).toBe("Optimizing tobacco quality and yield");
  });

  it("cleans lab PDF filenames into clean title, author, and year", () => {
    const meta = parseCiteMeta(
      "24-2024-杨佳宜-单金属（Ni, Fe, Co, Cu）负载的生物炭催化剂对催化性能的影响烟草秸秆热解产物分布.pdf",
    );
    expect(meta.year).toBe("2024");
    expect(meta.authors).toBe("杨佳宜");
    expect(meta.title).toBe(
      "单金属（Ni, Fe, Co, Cu）负载的生物炭催化剂对催化性能的影响烟草秸秆热解产物分布",
    );
  });

  it("extracts a publication year", () => {
    expect(citeYear("Frontiers in Plant Science, 2024, 15: 1500544.")).toBe("2024");
  });

  it("parses authors, journal, year and title from GB/T citation", () => {
    const meta = parseCiteMeta(
      "Fatma Abdelrhman, Jieyu Gao, Umeed Ali, 等. Assessment of goethite modified biochar on Cd and As[J]. Archives of Agronomy and Soil Science, 2022, 69(7): 1039-1054.",
    );
    expect(meta.authors).toBe("Fatma Abdelrhman, Jieyu Gao, Umeed Ali, 等");
    expect(meta.journal).toBe("Archives of Agronomy and Soil Science");
    expect(meta.year).toBe("2022");
    expect(meta.title).toBe("Assessment of goethite modified biochar on Cd and As");
  });

  it("groups in-text hits by section, keeping first-seen order", () => {
    const groups = groupCiteContextsBySection([
      { sectionLabel: "引言", snippet: "a[6]" },
      { sectionLabel: "结论", snippet: "b[6]" },
      { sectionLabel: "引言", snippet: "c[6]" },
    ]);
    expect(groups).toEqual([
      { sectionLabel: "引言", snippets: ["a[6]", "c[6]"] },
      { sectionLabel: "结论", snippets: ["b[6]"] },
    ]);
  });

  it("cleans PDF hyphenation artifacts and running journal headers", () => {
    const raw =
      "J.Y. Yang et al. Energy 313 (2024) 133844 The catalyst from to- bacco stalks showed good cata- lytic activity and large pore struc- ture.";
    const cleaned = cleanPdfChunkText(raw);
    expect(cleaned).not.toContain("Energy 313 (2024)");
    expect(cleaned).toContain("tobacco");
    expect(cleaned).toContain("catalytic");
    expect(cleaned).toContain("structure");
  });

  it("formats inline LaTeX formulas cleanly in snippets", () => {
    expect(cleanLatexSnippet("Yang et al. [1] prepared $\\mathrm{ZnCl_2}$-modified biochar.")).toBe(
      "Yang et al. [1] prepared ZnCl₂-modified biochar.",
    );
  });

  it("detects overlapping snippets for deduplication", () => {
    const clicked =
      "Supported transition-metal catalysts prepared by dispersing Ni, Fe, Co and Cu show enhanced catalytic activity [1].";
    const dup = "…prepared by dispersing Ni, Fe, Co and Cu show enhanced catalytic activity [1].";
    expect(isSnippetOverlapping(clicked, dup)).toBe(true);
    expect(isSnippetOverlapping(clicked, "Unrelated conclusion about pyrolysis oil yield [1].")).toBe(false);
  });

  it("extracts the sentence containing the clicked citation", () => {
    const para =
      "总体而言，现有认识仍存在明显缺口。针铁矿等改性材料对Cd与As的固定效果并不一致，反映二者化学行为相反[7]；已有研究多基于盆栽试验。";
    expect(extractClickedSentence(para, "7")).toBe(
      "针铁矿等改性材料对Cd与As的固定效果并不一致，反映二者化学行为相反[7]；",
    );
  });

  it("splits English abstract into sentences and marks quantitative/result findings", () => {
    const abstract =
      "The combined remediation of Cd and As in paddy soils faces many challenges. A pot study was conducted at 1% rate. The results showed that GBC amendments significantly improved growth by 25%.";
    const items = splitAbstractSentences(abstract);
    expect(items.length).toBe(3);
    expect(items[0].role).toBe("context");
    expect(items[2].role).toBe("finding");
  });

  it("highlights the most relevant sentence inside a long PDF chunk", () => {
    const chunk =
      "Pyrolysis is a common thermochemical process. Supported transition metal catalysts created by loading Ni, Fe, Co, and Cu onto porous biochar demonstrate enhanced catalytic activity. All reagents were purchased locally.";
    const res = highlightEvidenceSentences(
      chunk,
      "Supported transition-metal catalysts dispersing Ni, Fe, Co and Cu on porous supports show enhanced catalytic activity [1].",
    );
    expect(res.length).toBe(3);
    expect(res[1].matched).toBe(true);
    expect(res[0].matched).toBe(false);
  });

  it("detects mostly English text", () => {
    expect(
      isMostlyEnglish("The results showed that goethite modified biochar reduced Cd uptake significantly."),
    ).toBe(true);
    expect(isMostlyEnglish("针铁矿改性生物炭显著降低了水稻土中镉的生物有效性。")).toBe(false);
  });

  it("ranks full text chunks by relevance to query and filters copyright noise", () => {
    const fullText = [
      "© 2022 Elsevier Ltd. All rights reserved. ISSN 0048-9697.",
      "Introduction: Soil pollution is a global concern across agricultural regions worldwide for decades.",
      "In this pot study, goethite modified biochar (GBC1) significantly decreased Cd uptake while showing opposite behavior for As in paddy soil.",
      "Materials and methods: All reagents were analytical grade and purchased from local suppliers in Beijing.",
    ].join("\n\n");

    const ranked = rankFullTextChunks(fullText, "针铁矿改性生物炭对Cd与As固定效果相反", 2);
    expect(ranked.length).toBe(1);
    expect(ranked[0].relevant).toBe(true);
    expect(ranked[0].content).toContain("goethite modified biochar");
  });

  it("parses full text into paragraphs with detected section headings", () => {
    const fullText = [
      "1. Introduction This study investigates catalytic pyrolysis of tobacco stalks over biochar catalysts.",
      "4. Conclusions ZnCl2-modified biochar catalysts significantly promoted pyrolysis gas yield by 49.04%.",
    ].join("\n\n");
    const paras = parseFullTextParagraphs(fullText);
    expect(paras.length).toBe(2);
    expect(paras[0].heading).toBe("1. Introduction");
    expect(paras[1].heading).toBe("4. Conclusions");
  });
});
