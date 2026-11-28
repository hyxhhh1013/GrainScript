"use client";

import Image from "next/image";
import Link from "next/link";
import { BookOpenCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { SITE_CONFIG } from "@/lib/site-config";
import { useI18n } from "@/lib/i18n";

interface LabLogoProps {
  size?: "sm" | "md" | "lg";
  showText?: boolean;
  className?: string;
}

const sizes = {
  sm: { img: 36, icon: "h-4 w-4", title: "text-sm", sub: "text-[10px]" },
  md: { img: 44, icon: "h-5 w-5", title: "text-[15px]", sub: "text-[11px]" },
  lg: { img: 56, icon: "h-6 w-6", title: "text-base", sub: "text-xs" },
} as const;

export function LabLogo({ size = "md", showText = true, className }: LabLogoProps) {
  const s = sizes[size];
  const { locale, t } = useI18n();
  const hasCustomOrg = Boolean(process.env.NEXT_PUBLIC_ORG_NAME?.trim());
  const subtitle = hasCustomOrg ? SITE_CONFIG.orgName : t.brand.orgName;

  const content = (
    <div className={cn("flex items-center gap-3", className)}>
      <div
        className="relative flex shrink-0 items-center justify-center rounded-full bg-[#1a5632]/10 text-[#1a5632] ring-2 ring-[#1a5632]/15 ring-offset-2 ring-offset-[#f6f5f1]"
        style={{ width: s.img, height: s.img }}
      >
        {SITE_CONFIG.logoUrl ? (
          <Image
            src={SITE_CONFIG.logoUrl}
            alt={`${SITE_CONFIG.siteName} ${SITE_CONFIG.englishName}`}
            width={s.img}
            height={s.img}
            className="rounded-full object-cover"
            priority
          />
        ) : (
          <BookOpenCheck className={s.icon} aria-hidden="true" />
        )}
      </div>
      {showText && (
        <div className="min-w-0 leading-tight">
          <p className={cn("font-semibold tracking-tight text-[#1a3d2e]", s.title)}>
            {locale === "en" ? (
              SITE_CONFIG.englishName
            ) : (
              <>
                {SITE_CONFIG.siteName}{" "}
                <span className="font-mono text-[0.85em] font-medium tracking-wide text-[#1a5632]/75">
                  {SITE_CONFIG.englishName}
                </span>
              </>
            )}
          </p>
          <p className={cn("mt-0.5 text-[#5c6b63]", s.sub)}>{subtitle}</p>
        </div>
      )}
    </div>
  );

  return (
    <Link href="/" className="group inline-flex transition-opacity hover:opacity-90">
      {content}
    </Link>
  );
}
