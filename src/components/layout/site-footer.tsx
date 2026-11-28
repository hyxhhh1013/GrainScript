import { cn } from "@/lib/utils";
import { SITE_CONFIG } from "@/lib/site-config";

interface SiteFooterProps {
  className?: string;
}

export function SiteFooter({ className }: SiteFooterProps) {
  return (
    <footer
      className={cn(
        "relative mx-auto flex max-w-6xl flex-col items-center gap-2 border-t border-[#1a5632]/10 px-4 pb-10 pt-8 text-center sm:px-6",
        className,
      )}
    >
      <p className="text-xs text-[#6b7c72]">
        {SITE_CONFIG.siteName} {SITE_CONFIG.englishName} · {SITE_CONFIG.orgName}
      </p>
      <p className="text-[11px] text-[#9aa8a0]">{SITE_CONFIG.footerSubtitle}</p>
    </footer>
  );
}
