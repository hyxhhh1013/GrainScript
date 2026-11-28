/**
 * 从 pdfjs textContent 还原阅读顺序的行。
 * 双栏先读完左栏再读右栏；单栏仍按从上到下。
 */

import { readingLines } from "./reading-order.mjs";

export function groupTextContentLines(textContent) {
  return readingLines(textContent?.items || []);
}
