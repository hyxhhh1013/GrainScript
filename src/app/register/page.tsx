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
import { register as authRegister } from "@/services/auth";
import { getErrorMessage } from "@/lib/error-utils";
import { SITE_CONFIG } from "@/lib/site-config";

export default function RegisterPage() {
  const router = useRouter();
  const { refresh, user } = useAuth();
  const { locale, t } = useI18n();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  if (user) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await authRegister({ email, name, password, confirmPassword });
      await refresh();
      toast.success(t.auth.registerSuccess);
      router.push("/");
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-5rem)] items-center justify-center bg-[#faf9f6] px-4 py-12">
      <div className="w-full max-w-sm space-y-6 rounded-2xl border border-[#1a5632]/12 bg-white p-7 shadow-sm">
        <div className="text-center">
          <h1 className="text-xl font-semibold text-[#122820]">{t.auth.registerTitle}</h1>
          <p className="mt-1 text-sm text-[#6b7c72]">
            {locale === "en"
              ? SITE_CONFIG.englishName
              : `${SITE_CONFIG.siteName} · ${SITE_CONFIG.englishName}`}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">{t.auth.nameLabel}</Label>
            <Input
              type="text"
              placeholder={t.auth.namePlaceholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="h-9 text-sm"
            />
          </div>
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
              placeholder={t.auth.passwordPlaceholder}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              className="h-9 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t.auth.confirmPasswordLabel}</Label>
            <Input
              type="password"
              placeholder={t.auth.confirmPasswordPlaceholder}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={8}
              className="h-9 text-sm"
            />
          </div>
          <Button
            type="submit"
            className="w-full h-9 bg-[#1a5632] hover:bg-[#144a2a]"
            disabled={loading}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
            {t.auth.registerBtn}
          </Button>
        </form>

        <p className="text-center text-xs text-[#9aa8a0]">
          {t.auth.hasAccount}{" "}
          <Link href="/login" className="text-[#1a5632] hover:underline">
            {t.auth.loginBtn}
          </Link>
        </p>
      </div>
    </div>
  );
}
