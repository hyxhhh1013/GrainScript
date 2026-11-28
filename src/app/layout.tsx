import type { Metadata } from "next";
import { Toaster } from "@/components/ui/sonner";
import { SiteShell } from "@/components/layout/site-shell";
import { AuthProvider } from "@/lib/auth-context";
import { NavigationHistoryProvider } from "@/contexts/navigation-history";
import { I18nProvider } from "@/lib/i18n";
import { SITE_CONFIG } from "@/lib/site-config";
import "./globals.css";

const fullTitle = `${SITE_CONFIG.siteName} | ${SITE_CONFIG.englishName} - ${SITE_CONFIG.orgName}`;

export const metadata: Metadata = {
  title: fullTitle,
  description: SITE_CONFIG.tagline,
  keywords: [
    "GrainScript",
    "禾书耕文",
    "AI academic writing",
    "RAG",
    "citation verification",
    "科研论文写作",
    "文献检索",
    "SCI 排版",
  ],
  openGraph: {
    title: fullTitle,
    description: SITE_CONFIG.tagline,
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="antialiased">
      <body className="min-h-screen font-sans">
        <I18nProvider>
          <AuthProvider>
            <NavigationHistoryProvider>
              <SiteShell>{children}</SiteShell>
            </NavigationHistoryProvider>
          </AuthProvider>
        </I18nProvider>
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
