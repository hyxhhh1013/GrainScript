"use client";

import Link from "next/link";
import type { AppModule } from "@/contracts/modules";
import { getModuleHref, MODULE_ICON_MAP } from "@/lib/module-registry";
import { useI18n } from "@/lib/i18n";
import { ChevronRight } from "lucide-react";

interface HomeModuleCardProps {
  module: AppModule;
  variant?: "featured" | "tool";
  projectId?: string | null;
}

export function HomeModuleCard({ module, variant = "tool", projectId }: HomeModuleCardProps) {
  const { t } = useI18n();
  const Icon = MODULE_ICON_MAP[module.iconKey];
  const href = getModuleHref(module, projectId);

  const localizedMap: Record<string, { title: string; desc?: string }> = {
    workbench: { title: t.modules.workbenchTitle, desc: t.modules.workbenchDesc },
    "academic-paper": { title: t.modules.academicPaperTitle, desc: t.modules.academicPaperDesc },
    projects: { title: t.modules.projectsTitle, desc: t.modules.projectsDesc },
    knowledge: { title: t.modules.knowledgeTitle, desc: t.modules.knowledgeDesc },
    plagiarism: { title: t.modules.plagiarismTitle, desc: t.modules.plagiarismDesc },
    plot: { title: t.modules.plotTitle, desc: t.modules.plotDesc },
    "xrd-lab": { title: t.modules.xrdLabTitle, desc: t.modules.xrdLabDesc },
    presentation: { title: t.modules.presentationTitle },
    guide: { title: t.modules.guideTitle },
  };

  const localized = localizedMap[module.id];
  const title = localized?.title ?? module.title;
  const description = localized?.desc ?? module.description;

  if (variant === "featured") {
    return (
      <Link
        href={href}
        className="group relative flex flex-col overflow-hidden rounded-2xl border border-[#1a5632]/10 bg-white p-5 transition-all hover:border-[#1a5632]/25 hover:shadow-[0_8px_30px_-12px_rgba(26,86,50,0.2)]"
      >
        <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-[#1a5632]/[0.05] transition-transform group-hover:scale-110" />
        <div className="relative flex items-start justify-between">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1a5632]/10 text-[#1a5632]">
            <Icon className="h-5 w-5" />
          </div>
          <ChevronRight className="h-5 w-5 text-[#1a5632]/25 transition-all group-hover:translate-x-0.5 group-hover:text-[#1a5632]" />
        </div>
        <div className="relative mt-4 space-y-1.5">
          <h3 className="text-base font-semibold text-[#122820]">{title}</h3>
          <p className="line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-[#6b7c72]">
            {description}
          </p>
        </div>
      </Link>
    );
  }

  return (
    <Link
      href={href}
      className="group flex flex-col justify-between rounded-xl border border-[#1a5632]/10 bg-white/95 p-4 transition-all hover:border-[#1a5632]/25 hover:bg-white hover:shadow-[0_6px_20px_-10px_rgba(26,86,50,0.16)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#f0f4f1] text-[#1a5632] transition-colors group-hover:bg-[#1a5632]/12">
            <Icon className="h-4 w-4" />
          </div>
          <p className="truncate text-sm font-semibold text-[#122820]">{title}</p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-[#1a5632]/25 transition-transform group-hover:translate-x-0.5 group-hover:text-[#1a5632]" />
      </div>
      <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[#6b7c72]">{description}</p>
    </Link>
  );
}
