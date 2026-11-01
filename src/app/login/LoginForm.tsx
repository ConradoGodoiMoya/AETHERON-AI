"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { Eye, EyeOff, Loader2, LogIn, MailCheck, UserPlus } from "lucide-react";
import { BrandSymbol, BrandWordmark } from "@/components/brand/Brand";
import { createClient } from "@/lib/supabase/client";

const AetheronCore = dynamic(() => import("@/components/core/AetheronCore"), { ssr: false });

/**
 * Login e cadastro por e-mail e senha (Supabase Auth).
 * Google, Microsoft e telefone estão temporariamente desativados na interface; o cliente Supabase,
 * a rota /auth/callback (confirmação de e-mail e OAuth) e src/lib/supabase/providers.ts continuam
 * prontos para reativá-los.
 */

const ERROR_PT: [RegExp, string][] = [
  [/invalid login credentials/i, "E-mail ou senha incorretos."],
  [/user already registered|already been registered/i, "Já existe uma conta com este e-mail. Faça login."],
  [/password should be at least|weak password/i, "A senha deve ter pelo menos 8 caracteres."],
  [/invalid format|unable to validate email/i, "E-mail inválido."],
  [/signups not allowed|signup is disabled/i, "Novos cadastros estão temporariamente desativados."],
  [/rate limit|too many/i, "Muitas tentativas. Aguarde um minuto e tente de novo."],
  [/failed to fetch|network/i, "Sem conexão com o servidor de autenticação. Verifique sua internet e tente novamente."],
];

function translate(message: string): string {
  return ERROR_PT.find(([re]) => re.test(message))?.[1] ?? message;
}

/** Reasons sent by /auth/callback in `?error=`. */
const CALLBACK_ERRORS: Record<string, string> = {
  link_expired: "Este link expirou ou já foi usado. Entre com seu e-mail e senha ou peça um novo link.",
  denied: "Acesso cancelado. Tente novamente.",
  provider: "Não foi possível concluir o login. Entre com e-mail e senha.",
  auth: "Não foi possível concluir o login. Tente novamente.",
};

type Notice = { tone: "info" | "error" | "success"; text: string };

function initialNotice(params: URLSearchParams): Notice | null {
  if (params.get("confirmed")) return { tone: "success", text: "E-mail confirmado! Agora entre com seu e-mail e senha." };
  const reason = params.get("error");
  return reason ? { tone: "error", text: CALLBACK_ERRORS[reason] ?? CALLBACK_ERRORS.auth } : null;
}

const MIN_PASSWORD = 8;

export function LoginForm({ intent = "signin" }: { intent?: "signin" | "signup" }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") ?? "/dashboard";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const [mode, setMode] = useState<"signin" | "signup">(intent);
  const [pending, setPending] = useState<"submit" | "resend" | null>(null);
  const [notice, setNotice] = useState<Notice | null>(() => initialNotice(params));
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const supabase = createClient();
  const callbackUrl = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;

  function switchMode(target: "signin" | "signup") {
    setMode(target);
    setNotice(null);
    setUnconfirmedEmail(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");

    if (mode === "signup") {
      if (password.length < MIN_PASSWORD) {
        setNotice({ tone: "error", text: `A senha deve ter pelo menos ${MIN_PASSWORD} caracteres.` });
        return;
      }
      if (password !== String(form.get("confirm") ?? "")) {
        setNotice({ tone: "error", text: "As senhas não coincidem." });
        return;
      }
    }

    setPending("submit");
    setNotice(null);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          if (/email not confirmed/i.test(error.message)) {
            setUnconfirmedEmail(email);
            setNotice({ tone: "info", text: "E-mail ainda não confirmado. Abra o link enviado para sua caixa de entrada (confira o spam)." });
          } else {
            setNotice({ tone: "error", text: translate(error.message) });
          }
          return;
        }
        router.replace(safeNext);
        router.refresh();
        return;
      }

      const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callbackUrl() } });
      if (error) {
        setNotice({ tone: "error", text: translate(error.message) });
        return;
      }
      if (data.session) {
        // Email confirmation disabled in Supabase: the account is already signed in.
        router.replace(safeNext);
        router.refresh();
        return;
      }
      setUnconfirmedEmail(email);
      setNotice({ tone: "success", text: `Conta criada! Enviamos um link de confirmação para ${email}. Abra-o para ativar a conta.` });
    } catch (err) {
      setNotice({ tone: "error", text: translate(err instanceof Error ? err.message : "Falha inesperada.") });
    } finally {
      setPending(null);
    }
  }

  async function resendConfirmation() {
    if (!supabase || !unconfirmedEmail) return;
    setPending("resend");
    const { error } = await supabase.auth.resend({ type: "signup", email: unconfirmedEmail, options: { emailRedirectTo: callbackUrl() } });
    setPending(null);
    setNotice(error ? { tone: "error", text: translate(error.message) } : { tone: "success", text: "Novo link de confirmação enviado. Verifique sua caixa de entrada (e o spam)." });
  }

  const disabled = !supabase || pending !== null;
  const signup = mode === "signup";

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-8">
      <div className="pointer-events-none absolute inset-0 opacity-60">
        <AetheronCore status={pending ? "thinking" : "idle"} />
      </div>

      <section className="glass relative w-full max-w-sm p-6">
        <Link href="/" className="mb-6 flex flex-col items-center gap-2 text-center">
          <BrandSymbol size={64} glow />
          <BrandWordmark className="text-base text-white" />
          <span className="text-[10px] uppercase tracking-[0.2em] text-aether-300/80">Acesso ao ecossistema</span>
        </Link>

        {!supabase && (
          <div className="mb-4 rounded-lg border border-signal-warn/30 bg-signal-warn/5 px-3 py-2 text-xs text-amber-200">
            Login desativado neste ambiente (modo local de desenvolvimento).{" "}
            <Link href="/dashboard" className="font-medium underline underline-offset-2">
              Entrar sem login
            </Link>
          </div>
        )}

        <h1 className="mb-4 text-base font-semibold text-zinc-100">{signup ? "Crie sua conta grátis" : "Entrar no Aetheron OS"}</h1>

        <form onSubmit={(e) => void submit(e)} className="space-y-3" noValidate={false}>
          <div>
            <label className="label" htmlFor="email">
              E-mail
            </label>
            <input id="email" name="email" type="email" required autoComplete="email" inputMode="email" placeholder="voce@empresa.com" className="field" />
          </div>
          <div>
            <label className="label" htmlFor="password">
              Senha
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                minLength={signup ? MIN_PASSWORD : undefined}
                autoComplete={signup ? "new-password" : "current-password"}
                className="field pr-9"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 hover:text-zinc-200"
                aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {signup && <p className="mt-1 text-[11px] text-zinc-600">Mínimo de {MIN_PASSWORD} caracteres.</p>}
          </div>
          {signup && (
            <div>
              <label className="label" htmlFor="confirm">
                Confirmar senha
              </label>
              <input id="confirm" name="confirm" type={showPassword ? "text" : "password"} required minLength={MIN_PASSWORD} autoComplete="new-password" className="field" />
            </div>
          )}

          <button type="submit" className="btn-primary w-full" disabled={disabled}>
            {pending === "submit" ? <Loader2 className="h-4 w-4 animate-spin" /> : signup ? <UserPlus className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
            {signup ? "Criar conta" : "Entrar"}
          </button>

          {unconfirmedEmail && (
            <button type="button" className="btn-ghost w-full justify-center" disabled={disabled} onClick={() => void resendConfirmation()}>
              {pending === "resend" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MailCheck className="h-4 w-4" />} Reenviar e-mail de confirmação
            </button>
          )}
        </form>

        {notice && (
          <p
            role={notice.tone === "error" ? "alert" : "status"}
            className={
              notice.tone === "error"
                ? "mt-3 rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200"
                : notice.tone === "success"
                  ? "mt-3 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200"
                  : "mt-3 rounded-lg border border-rim bg-void/60 px-3 py-2 text-xs text-zinc-300"
            }
          >
            {notice.text}
          </p>
        )}

        <p className="mt-4 text-center text-xs text-zinc-500">
          {signup ? (
            <>
              Já tem conta?{" "}
              <button type="button" onClick={() => switchMode("signin")} className="text-aether-300 hover:text-aether-200">
                Fazer login
              </button>
            </>
          ) : (
            <>
              Ainda não tem conta?{" "}
              <button type="button" onClick={() => switchMode("signup")} className="text-aether-300 hover:text-aether-200">
                Cadastrar
              </button>
            </>
          )}
        </p>

        <p className="mt-5 text-center text-[10px] leading-relaxed text-zinc-600">
          Ao continuar, você concorda com os{" "}
          <Link href="/termos" target="_blank" className="underline underline-offset-2 hover:text-zinc-300">
            Termos de Serviço
          </Link>{" "}
          e a{" "}
          <Link href="/privacidade" target="_blank" className="underline underline-offset-2 hover:text-zinc-300">
            Política de Privacidade
          </Link>{" "}
          do Aetheron OS.
        </p>
      </section>
    </main>
  );
}
