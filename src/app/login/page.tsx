"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { useI18n } from "@/lib/i18n";
import { getErrorMessage } from "@/lib/error-utils";
import { SITE_CONFIG } from "@/lib/site-config";

export default function LoginPage() {
  const router = useRouter();
  const { login, user } = useAuth();
  const { locale, t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  if (user) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(email, password);
      toast.success(t.auth.loginSuccess);
      router.push("/");
    } catch (err: unknown) {
      const message = err instanceof Error ? getErrorMessage(err) : t.auth.loginFailed;
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-5rem)] items-center justify-center bg-[#faf9f6] px-4 py-12">
      <div className="w-full max-w-sm space-y-6 rounded-2xl border border-[#1a5632]/12 bg-white p-7 shadow-sm">
        <div className="text-center">
          <h1 className="text-xl font-semibold text-[#122820]">{t.auth.loginTitle}</h1>
          <p className="mt-1 text-sm text-[#6b7c72]">
            {locale === "en"
              ? SITE_CONFIG.englishName
              : `${SITE_CONFIG.siteName} · ${SITE_CONFIG.englishName}`}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">{t.auth.emailLabel}</Label>
            <Input
              type="email"
              placeholder={t.auth.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="h-9 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t.auth.passwordLabel}</Label>
            <Input
              type="password"
              placeholder="••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="h-9 text-sm"
            />
          </div>
          <Button
            type="submit"
            className="w-full h-9 bg-[#1a5632] hover:bg-[#144a2a]"
            disabled={loading}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
            {t.auth.loginBtn}
          </Button>
        </form>

        <p className="text-center text-xs text-[#9aa8a0]">
          {t.auth.noAccount}{" "}
          <Link href="/register" className="text-[#1a5632] hover:underline">
            {t.auth.registerBtn}
          </Link>
        </p>
      </div>
    </div>
  );
}
