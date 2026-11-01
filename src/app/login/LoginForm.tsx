"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { ArrowLeft, Loader2, LogIn, Mail, MessageSquareText, Smartphone, UserPlus } from "lucide-react";
import type { Provider } from "@supabase/supabase-js";
import { BrandSymbol, BrandWordmark } from "@/components/brand/Brand";
import { GoogleIcon, MicrosoftIcon } from "@/components/ui/BrandIcons";
import { createClient } from "@/lib/supabase/client";
import { useAuthProviders } from "@/lib/supabase/providers";
import { cn } from "@/lib/utils";

const AetheronCore = dynamic(() => import("@/components/core/AetheronCore"), { ssr: false });

type Step = "choose" | "email" | "phone" | "phone-code";

/** Brazilian numbers are accepted with or without +55; anything else must be full E.164. */
function toE164(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (raw.trim().startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10 || digits.length === 11) return `+55${digits}`;
  if (digits.length >= 12 && digits.length <= 13 && digits.startsWith("55")) return `+${digits}`;
  return null;
}

const ERROR_PT: [RegExp, string][] = [
  [/invalid login credentials/i, "E-mail ou senha incorretos."],
  [/provider is not enabled|unsupported provider/i, "Este provedor ainda não foi ativado no Supabase (Authentication → Providers)."],
  [/phone.*(provider|signups).*disabled|sms.*not.*configured|unsupported phone provider/i, "Login por telefone não está ativado no Supabase (Authentication → Providers → Phone, com um provedor de SMS)."],
  [/token has expired|invalid.*otp|otp.*invalid/i, "Código inválido ou expirado. Peça um novo código."],
  [/rate limit|too many/i, "Muitas tentativas. Aguarde um minuto e tente de novo."],
];

function translate(message: string): string {
  return ERROR_PT.find(([re]) => re.test(message))?.[1] ?? message;
}

/** Reasons sent by /auth/callback in `?error=`. */
const CALLBACK_ERRORS: Record<string, string> = {
  link_expired: "Este link expirou ou já foi usado. Entre com seu e-mail e senha ou peça um novo link.",
  denied: "Acesso cancelado no provedor. Tente novamente ou use outra forma de login.",
  provider: "O provedor de login recusou a solicitação. Tente novamente ou entre com e-mail e senha.",
  auth: "Não foi possível concluir o login. Tente novamente.",
};

const PROVIDER_LABEL = { google: "Google", azure: "Microsoft", phone: "telefone" } as const;

function initialMessage(params: URLSearchParams): string | null {
  if (params.get("confirmed")) return "E-mail confirmado! Agora entre com seu e-mail e senha.";
  const reason = params.get("error");
  return reason ? (CALLBACK_ERRORS[reason] ?? CALLBACK_ERRORS.auth) : null;
}

export function LoginForm({ intent = "signin" }: { intent?: "signin" | "signup" }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") ?? "/dashboard";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const [step, setStep] = useState<Step>("choose");
  const [mode, setMode] = useState<"signin" | "signup">(intent);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(() => initialMessage(params));
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const supabase = createClient();
  const providers = useAuthProviders(supabase !== null);
  const callbackUrl = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;

  /** False only once Supabase confirmed the method is switched off. */
  const available = (method: keyof typeof PROVIDER_LABEL) => providers?.[method] ?? true;
  const unavailableMessage = (method: keyof typeof PROVIDER_LABEL) =>
    `Login com ${PROVIDER_LABEL[method]} ainda não está disponível. Use e-mail e senha por enquanto.`;

  function go(nextStep: Step) {
    if (nextStep === "phone" && !available("phone")) {
      setMessage(unavailableMessage("phone"));
      return;
    }
    setMessage(null);
    setStep(nextStep);
  }

  function finish() {
    router.replace(safeNext);
    router.refresh();
  }

  async function oauth(provider: Extract<Provider, "google" | "azure">) {
    if (!supabase) return;
    if (!available(provider)) {
      setMessage(unavailableMessage(provider));
      return;
    }
    setPending(provider);
    setMessage(null);
    // Redirects the whole page to the provider; the callback route exchanges the code for a session.
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: callbackUrl(),
        // Azure (Microsoft) needs the email scope to return the user's address.
        ...(provider === "azure" ? { scopes: "email openid profile" } : {}),
      },
    });
    if (error) {
      setPending(null);
      setMessage(translate(error.message));
    }
  }

  async function submitEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    setPending("email");
    setMessage(null);

    const { error } =
      mode === "signin"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callbackUrl() } });

    setPending(null);
    if (error) {
      if (/email not confirmed/i.test(error.message)) {
        setUnconfirmedEmail(email);
        setMessage("E-mail ainda não confirmado. Abra o link enviado para sua caixa de entrada neste mesmo navegador.");
      } else {
        setMessage(translate(error.message));
      }
      return;
    }
    if (mode === "signup") {
      setMessage("Conta criada. Confirme pelo link enviado ao seu e-mail, abrindo-o neste mesmo navegador.");
      return;
    }
    finish();
  }

  async function resendConfirmation() {
    if (!supabase || !unconfirmedEmail) return;
    setPending("resend");
    const { error } = await supabase.auth.resend({ type: "signup", email: unconfirmedEmail, options: { emailRedirectTo: callbackUrl() } });
    setPending(null);
    setMessage(error ? translate(error.message) : "Novo link de confirmação enviado. Verifique sua caixa de entrada (e o spam).");
  }

  async function requestPhoneCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const e164 = toE164(phone);
    if (!e164) {
      setMessage("Número inválido. Use DDD + número (ex.: 11 91234-5678) ou o formato internacional +55…");
      return;
    }
    setPending("phone");
    setMessage(null);
    // Creates the account on first use; Supabase sends a 6-digit SMS code.
    const { error } = await supabase.auth.signInWithOtp({ phone: e164 });
    setPending(null);
    if (error) {
      setMessage(translate(error.message));
      return;
    }
    setPhone(e164);
    setStep("phone-code");
    setMessage(`Enviamos um código por SMS para ${e164}.`);
  }

  async function verifyPhoneCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const token = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\D/g, "");
    setPending("verify");
    setMessage(null);
    const { error } = await supabase.auth.verifyOtp({ phone, token, type: "sms" });
    setPending(null);
    if (error) {
      setMessage(translate(error.message));
      return;
    }
    finish();
  }

  const disabled = !supabase || pending !== null;
  const spinner = (key: string) => pending === key && <Loader2 className="h-4 w-4 animate-spin" />;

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

        {step === "choose" && (
          <div className="space-y-2.5">
            <h1 className="mb-1 text-base font-semibold text-zinc-100">{intent === "signup" ? "Crie sua conta grátis" : "Entrar no Aetheron OS"}</h1>
            <SocialButton onClick={() => void oauth("google")} disabled={disabled} soon={!available("google")} icon={<GoogleIcon className="h-5 w-5" />}>
              {spinner("google")} Continuar com Google
            </SocialButton>
            <SocialButton onClick={() => void oauth("azure")} disabled={disabled} soon={!available("azure")} icon={<MicrosoftIcon className="h-5 w-5" />}>
              {spinner("azure")} Continuar com Microsoft
            </SocialButton>

            <div className="flex items-center gap-3 py-1 text-[10px] uppercase tracking-[0.18em] text-zinc-600">
              <span className="h-px flex-1 bg-rim" /> ou <span className="h-px flex-1 bg-rim" />
            </div>

            <SocialButton
              onClick={() => go("email")}
              disabled={!supabase}
              icon={
                <span className="flex items-center gap-0.5 text-aether-300">
                  <Mail className="h-4 w-4" />
                  <Smartphone className="h-4 w-4" />
                </span>
              }
            >
              Continuar com e-mail ou telefone
            </SocialButton>
          </div>
        )}

        {step !== "choose" && (
          <button type="button" className="mb-3 flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-200" onClick={() => go(step === "phone-code" ? "phone" : "choose")}>
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar
          </button>
        )}

        {(step === "email" || step === "phone") && (
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-rim bg-void/60 p-1" role="tablist" aria-label="Forma de acesso">
            {(
              [
                { id: "email", label: "E-mail", icon: Mail },
                { id: "phone", label: "Telefone", icon: Smartphone },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={step === t.id}
                onClick={() => go(t.id)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs transition",
                  step === t.id ? "bg-aether-500/25 text-zinc-100" : "text-zinc-500 hover:text-zinc-200",
                )}
              >
                <t.icon className="h-3.5 w-3.5" /> {t.label}
                {t.id === "phone" && !available("phone") && <SoonTag />}
              </button>
            ))}
          </div>
        )}

        {step === "email" && (
          <form onSubmit={(e) => void submitEmail(e)} className="space-y-3">
            <div>
              <label className="label" htmlFor="email">E-mail</label>
              <input id="email" name="email" type="email" required autoComplete="email" className="field" />
            </div>
            <div>
              <label className="label" htmlFor="password">Senha</label>
              <input
                id="password"
                name="password"
                type="password"
                required
                minLength={8}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                className="field"
              />
            </div>
            {unconfirmedEmail && (
              <button type="button" className="btn-ghost w-full" disabled={disabled} onClick={() => void resendConfirmation()}>
                Reenviar e-mail de confirmação
              </button>
            )}
            <button type="submit" className="btn-primary w-full" disabled={disabled}>
              {spinner("email") || (mode === "signin" ? <LogIn className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />)}
              {mode === "signin" ? "Entrar" : "Criar conta"}
            </button>
            <button
              type="button"
              className="w-full text-center text-xs text-zinc-500 hover:text-aether-300"
              onClick={() => setMode((m) => (m === "signin" ? "signup" : "signin"))}
            >
              {mode === "signin" ? "Ainda não tem conta? Criar conta" : "Já tem conta? Entrar"}
            </button>
          </form>
        )}

        {step === "phone" && (
          <form onSubmit={(e) => void requestPhoneCode(e)} className="space-y-3">
            <div>
              <label className="label" htmlFor="phone">Celular</label>
              <input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                required
                placeholder="(11) 91234-5678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="field"
              />
              <p className="mt-1 text-[11px] text-zinc-600">Enviaremos um código de 6 dígitos por SMS. A conta é criada no primeiro acesso.</p>
            </div>
            <button type="submit" className="btn-primary w-full" disabled={disabled}>
              {spinner("phone") || <MessageSquareText className="h-4 w-4" />} Enviar código
            </button>
          </form>
        )}

        {step === "phone-code" && (
          <form onSubmit={(e) => void verifyPhoneCode(e)} className="space-y-3">
            <div>
              <label className="label" htmlFor="code">Código recebido</label>
              <input
                id="code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,7}"
                maxLength={7}
                required
                placeholder="123456"
                className="field text-center font-mono text-lg tracking-[0.5em]"
              />
            </div>
            <button type="submit" className="btn-primary w-full" disabled={disabled}>
              {spinner("verify") || <LogIn className="h-4 w-4" />} Verificar e entrar
            </button>
          </form>
        )}

        {message && <p className="mt-3 rounded-lg border border-rim bg-void/60 px-3 py-2 text-xs text-zinc-300">{message}</p>}

        {step === "choose" && (
          <p className="mt-4 text-center text-xs text-zinc-500">
            {intent === "signup" ? (
              <>
                Já tem conta?{" "}
                <Link href="/login" className="text-aether-300 hover:text-aether-200">
                  Fazer login
                </Link>
              </>
            ) : (
              <>
                Ainda não tem conta?{" "}
                <Link href="/register" className="text-aether-300 hover:text-aether-200">
                  Cadastrar
                </Link>
              </>
            )}
          </p>
        )}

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

function SoonTag() {
  return <span className="rounded-full border border-rim px-1.5 py-px text-[9px] font-normal uppercase tracking-wider text-zinc-500">em breve</span>;
}

function SocialButton({
  icon,
  children,
  onClick,
  disabled,
  soon = false,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
  onClick: () => void;
  disabled: boolean;
  /** Provider not enabled yet: still clickable, explains instead of redirecting. */
  soon?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border border-rim bg-white/[0.03] px-4 py-2.5 text-sm font-medium text-zinc-100 transition hover:border-aether-500/50 hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-50",
        soon && "opacity-60",
      )}
    >
      <span className="grid w-6 shrink-0 place-items-center">{icon}</span>
      <span className="flex flex-1 items-center justify-center gap-2 pr-6">
        {children}
        {soon && <SoonTag />}
      </span>
    </button>
  );
}
