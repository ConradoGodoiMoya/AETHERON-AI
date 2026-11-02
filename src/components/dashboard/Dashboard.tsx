"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Bot, CheckCircle2, Cpu, LayoutTemplate, X, Zap } from "lucide-react";
import { BrandSymbol } from "@/components/brand/Brand";
import { AppHeader } from "@/components/shell/AppHeader";
import { PLANS } from "@/lib/billing/plans";
import { useCredits } from "@/lib/store/credits";

const AREAS = [
  { href: "/studio", icon: Bot, title: "Criar IA", text: "Configure e teste agentes autônomos com memória, ferramentas e base de conhecimento.", accent: "from-aether-500/30" },
  { href: "/os", icon: LayoutTemplate, title: "Criar SaaS", text: "Descreva o sistema e receba banco, API, autenticação, telas e preview ao vivo.", accent: "from-cyan-400/25" },
  { href: "/robotics", icon: Cpu, title: "Criar Robôs", text: "Carcaça CAD 3D pronta para impressão e firmware ESP32 com fail-safe.", accent: "from-amber-400/25" },
];

/** Signed-in home: credit balance and the three creation areas. */
export function Dashboard() {
  const balance = useCredits((s) => s.balance);
  const openUpgrade = useCredits((s) => s.openUpgrade);
  const plan = PLANS.find((p) => p.id === balance?.plan);
  const pct = balance ? Math.round((balance.remaining / Math.max(1, balance.monthly)) * 100) : 0;
  const [checkout, setCheckout] = useState<"success" | "cancel" | null>(null);

  // Back from Stripe Checkout: show the outcome and poll the balance while the webhook lands
  // (card is instant; Pix confirms in seconds; boleto takes up to 3 business days).
  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get("checkout");
    if (status !== "success" && status !== "cancel") return;
    setCheckout(status);
    window.history.replaceState(null, "", "/dashboard");
    if (status !== "success") return;
    const refresh = useCredits.getState().refresh;
    const timers = [1500, 4000, 9000, 20000].map((ms) => window.setTimeout(() => void refresh(), ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {checkout && (
          <div role="status" className={`mb-6 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${checkout === "success" ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-100" : "border-rim bg-panel/70 text-zinc-300"}`}>
            {checkout === "success" && <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />}
            <p className="flex-1">
              {checkout === "success"
                ? "Pagamento recebido! Cartão e carteiras liberam os créditos na hora; Pix em instantes; boleto após a compensação (até 3 dias úteis)."
                : "Pagamento cancelado. Nada foi cobrado."}
            </p>
            <button type="button" onClick={() => setCheckout(null)} className="text-zinc-400 hover:text-zinc-100" aria-label="Fechar aviso">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-4">
          <BrandSymbol size={56} glow />
          <div>
            <h1 className="text-2xl font-semibold text-white">Bem-vindo ao Aetheron OS</h1>
            <p className="text-sm text-zinc-400">Escolha uma área para começar. Cada geração concluída usa 1 crédito.</p>
          </div>
        </div>

        <section className="glass mt-8 flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="min-w-[220px] flex-1">
            <p className="flex items-center gap-2 text-sm text-zinc-300">
              <Zap className="h-4 w-4 text-aether-300" /> Créditos restantes
              {plan && <span className="rounded-md bg-aether-500/15 px-1.5 py-0.5 text-[11px] text-aether-200">Plano {plan.name}</span>}
            </p>
            <p className="mt-1 font-mono text-3xl font-semibold text-white">{balance ? `${balance.remaining}/${balance.monthly}` : "—"}</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-void">
              <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-aether-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <button type="button" className="btn-primary" onClick={() => openUpgrade()}>
            Fazer upgrade
          </button>
        </section>

        <section className="mt-8 grid gap-4 md:grid-cols-3">
          {AREAS.map((a) => (
            <Link key={a.href} href={a.href} className={`glass group bg-gradient-to-br ${a.accent} to-transparent p-6 transition hover:shadow-glow-strong`}>
              <a.icon className="h-7 w-7 text-white" />
              <p className="mt-4 text-lg font-semibold text-white">{a.title}</p>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{a.text}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-sm text-aether-200">
                Abrir <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </section>
      </main>
    </div>
  );
}
