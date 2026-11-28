"use client";

import { usePathname } from "next/navigation";
import { HomeTopBar } from "@/components/home/home-top-bar";
import { LabBackground } from "@/components/layout/lab-background";
import { SiteFooter } from "@/components/layout/site-footer";
import { siteShellClass } from "@/lib/site-theme";

const PASS_THROUGH_PREFIXES = ["/presentation", "/admin"];
const FULL_BLEED_PREFIXES = ["/workbench", "/plot", "/reader", "/plagiarism", "/xrd-lab"];
const WIDE_PREFIXES = ["/knowledge", "/directions", "/projects", "/academic-paper", "/analysis"];

function shouldSkipShell(pathname: string): boolean {
  return pathname === "/" || PASS_THROUGH_PREFIXES.some((p) => pathname.startsWith(p));
}

function isFullBleed(pathname: string): boolean {
  return FULL_BLEED_PREFIXES.some((p) => pathname.startsWith(p));
}

function isWideShell(pathname: string): boolean {
  return WIDE_PREFIXES.some((p) => pathname.startsWith(p));
}

export function SiteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";

  if (shouldSkipShell(pathname)) {
    return <>{children}</>;
  }

  const fullBleed = isFullBleed(pathname);
  const wide = isWideShell(pathname);

  return (
    <div className={siteShellClass}>
      <LabBackground />
      {!fullBleed ? <HomeTopBar wide={wide} /> : null}
      {fullBleed ? (
        <div className="relative flex min-h-screen flex-col">{children}</div>
      ) : (
        <>
          <main
            className={
              wide
                ? "relative mx-auto max-w-[92rem] px-4 pb-6 pt-5 sm:px-6 lg:px-8 sm:pt-6"
                : "relative mx-auto max-w-6xl px-4 pb-6 pt-6 sm:px-6 sm:pt-8"
            }
          >
            {children}
          </main>
          <SiteFooter className={wide ? "max-w-[92rem] lg:px-8" : undefined} />
        </>
      )}
    </div>
  );
}
