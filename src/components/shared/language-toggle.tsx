"use client";

import { Globe } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface LanguageToggleProps {
  className?: string;
}

export function LanguageToggle({ className }: LanguageToggleProps) {
  const { locale, toggleLocale, t } = useI18n();

  return (
    <button
      type="button"
      onClick={toggleLocale}
      title={t.nav.switchLangTitle}
      aria-label={t.nav.switchLangTitle}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-[#1a5632]/15 bg-white/75 px-2.5 py-1.5 text-xs font-medium text-[#3d4f46] transition-colors hover:border-[#1a5632]/30 hover:bg-[#1a5632]/8 hover:text-[#1a5632]",
        className,
      )}
    >
      <Globe className="h-3.5 w-3.5 opacity-75" />
      <span className="font-mono tracking-tight">{locale === "zh" ? "EN" : "中文"}</span>
    </button>
  );
}
