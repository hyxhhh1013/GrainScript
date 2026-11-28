import { describe, expect, it } from "vitest";
import { I18N_MESSAGES, normalizeLocale } from "@/lib/i18n";

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("i18n dictionary & locale helpers", () => {
  it("keeps zh and en translation keys strictly symmetric", () => {
    const zhKeys = collectKeys(I18N_MESSAGES.zh as unknown as Record<string, unknown>);
    const enKeys = collectKeys(I18N_MESSAGES.en as unknown as Record<string, unknown>);
    expect(enKeys).toEqual(zhKeys);
    expect(zhKeys.length).toBeGreaterThan(40);
  });

  it("ensures every translation string is non-empty", () => {
    for (const locale of ["zh", "en"] as const) {
      const checkNonEmpty = (obj: Record<string, unknown>) => {
        for (const v of Object.values(obj)) {
          if (typeof v === "string") {
            expect(v.trim().length).toBeGreaterThan(0);
          } else if (v && typeof v === "object") {
            checkNonEmpty(v as Record<string, unknown>);
          }
        }
      };
      checkNonEmpty(I18N_MESSAGES[locale] as unknown as Record<string, unknown>);
    }
  });

  it("normalizes locale strings safely", () => {
    expect(normalizeLocale("en")).toBe("en");
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("zh-CN")).toBe("zh");
    expect(normalizeLocale("fr")).toBeNull();
    expect(normalizeLocale(null)).toBeNull();
  });
});
