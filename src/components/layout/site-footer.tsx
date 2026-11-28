"use client";

import { cn } from "@/lib/utils";
import { SITE_CONFIG } from "@/lib/site-config";
import { useI18n } from "@/lib/i18n";

interface SiteFooterProps {
  className?: string;
}

export function SiteFooter({ className }: SiteFooterProps) {
  const { locale, t } = useI18n();
  const hasCustomOrg = Boolean(process.env.NEXT_PUBLIC_ORG_NAME?.trim());
  const hasCustomSub = Boolean(process.env.NEXT_PUBLIC_FOOTER_SUBTITLE?.trim());
  const orgText = hasCustomOrg ? SITE_CONFIG.orgName : t.brand.orgName;
  const subText = hasCustomSub ? SITE_CONFIG.footerSubtitle : t.brand.footerSubtitle;

  return (
    <footer
      className={cn(
        "relative mx-auto flex max-w-6xl flex-col items-center gap-2 border-t border-[#1a5632]/10 px-4 pb-10 pt-8 text-center sm:px-6",
        className,
      )}
    >
      <p className="text-xs text-[#6b7c72]">
        {locale === "en"
          ? `${SITE_CONFIG.englishName} · ${orgText}`
          : `${SITE_CONFIG.siteName} ${SITE_CONFIG.englishName} · ${orgText}`}
      </p>
      <p className="text-[11px] text-[#9aa8a0]">{subText}</p>
    </footer>
  );
}
