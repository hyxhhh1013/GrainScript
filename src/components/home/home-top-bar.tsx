"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, Play, LogIn, LogOut, User, LayoutDashboard } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useI18n } from "@/lib/i18n";
import { LabLogo } from "@/components/home/lab-logo";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { Button } from "@/components/ui/button";

export function HomeTopBar({ wide = false }: { wide?: boolean } = {}) {
  const { user, logout } = useAuth();
  const { t } = useI18n();
  const router = useRouter();

  const navItems = [
    { href: "/guide", label: t.nav.guide, icon: BookOpen },
    { href: "/presentation", label: t.nav.presentation, icon: Play },
  ] as const;

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  return (
    <header className="sticky top-0 z-20 border-b border-border/70 bg-[#f6f5f1]/85 backdrop-blur-lg">
      <div
        className={`mx-auto flex h-[4.25rem] items-center justify-between px-4 sm:px-6 ${
          wide ? "max-w-[92rem] lg:px-8" : "max-w-6xl"
        }`}
      >
        <LabLogo size="md" />

        <nav className="flex items-center gap-1.5">
          {navItems.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm text-[#3d4f46] transition-colors hover:bg-[#1a5632]/8 hover:text-[#1a5632]"
            >
              <Icon className="h-4 w-4 opacity-70" />
              <span className="hidden sm:inline">{label}</span>
            </Link>
          ))}

          <LanguageToggle className="mx-0.5" />

          {user ? (
            <div className="flex items-center gap-1 ml-1">
              <span className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm text-[#3d4f46]">
                <User className="h-4 w-4 opacity-70" />
                <span className="hidden sm:inline">{user.name || user.email}</span>
              </span>
              {user.role === "admin" && (
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-[#1a5632] bg-[#1a5632]/8 transition-colors hover:bg-[#1a5632]/14 hover:text-[#144a2a]"
                >
                  <LayoutDashboard className="h-4 w-4" />
                  <span className="hidden sm:inline">{t.nav.admin}</span>
                </Link>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-full text-xs text-[#6b7c72] hover:text-[#1a5632]"
                onClick={() => void handleLogout()}
              >
                <LogOut className="h-3.5 w-3.5 mr-1" />
                {t.nav.logout}
              </Button>
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1a5632] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#144a2a]"
            >
              <LogIn className="h-4 w-4" />
              {t.nav.login}
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
