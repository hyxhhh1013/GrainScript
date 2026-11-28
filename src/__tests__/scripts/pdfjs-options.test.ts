import { describe, expect, it } from "vitest";
import {
  buildPdfJsDocumentParams,
  isPdfHeaderValid,
} from "../../../scripts/lib/pdfjs-options.mjs";

describe("pdfjs-options", () => {
  it("attaches cMapUrl, cMapPacked, and standardFontDataUrl when pdfjs-dist assets exist", () => {
    const data = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const params = buildPdfJsDocumentParams(data);
    expect(params.data).toBe(data);
    expect(params.verbosity).toBe(0);
    expect(params.cMapPacked).toBe(true);
    expect(params.cMapUrl).toMatch(/pdfjs-dist\/cmaps\/$/);
    expect(params.standardFontDataUrl).toMatch(/pdfjs-dist\/standard_fonts\/$/);
  });

  it("validates PDF header and rejects HTML/corrupt payloads", () => {
    expect(isPdfHeaderValid(Buffer.from("%PDF-1.7\n1 0 obj"))).toBe(true);
    expect(isPdfHeaderValid(Buffer.from("   %PDF-1.4\n"))).toBe(true);
    expect(isPdfHeaderValid(Buffer.from("<!DOCTYPE html><html>404 Not Found</html>"))).toBe(false);
    expect(isPdfHeaderValid(Buffer.from(""))).toBe(false);
  });
});
