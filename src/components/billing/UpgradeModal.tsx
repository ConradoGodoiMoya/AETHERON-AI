"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { CreditCard, Loader2, Lock, Settings2, Sparkles, X } from "lucide-react";
import type { PlanId } from "@/lib/billing/plans";
import { formatCents, RECHARGE_PACKS } from "@/lib/billing/plans";
import { openBillingPortal, startCheckout } from "@/lib/billing/checkout-client";
import { cn } from "@/lib/utils";
import { useCredits } from "@/lib/store/credits";
import { PlansGrid } from "./PlansGrid";

/** Upgrade / top-up modal. Opens from the navbar counter or when a generation is blocked. */
export function UpgradeModal() {
  const open = useCredits((s) => s.upgradeOpen);
  const reason = useCredits((s) => s.upgradeReason);
  const balance = useCredits((s) => s.balance);
  const close = useCredits((s) => s.closeUpgrade);
  const [notice, setNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setBusy(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  async function run(key: string, action: () => Promise<{ success: boolean; error?: string }>) {
    setBusy(key);
    setNotice(null);
    const result = await action();
    // On success the browser is already navigating to Stripe.
    if (!result.success) {
      setBusy(null);
      setNotice({ tone: "error", text: result.error ?? "Falha ao iniciar o pagamento." });
    }
  }

  function choose(plan: PlanId) {
    if (plan === "enterprise") {
      window.location.href = "mailto:conradogodoi19@gmail.com?subject=Plano%20Enterprise%20Aetheron%20OS";
      return;
    }
    if (plan === "free") return;
    void run(`plan:${plan}`, () => startCheckout({ kind: "plan", planId: plan }));
  }

  const paidPlan = balance && balance.plan !== "free";

  // Portal to <body>: the header's backdrop-filter would otherwise trap this fixed overlay.
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
          role="dialog"
          aria-modal="true"
          aria-label="Planos e créditos"
        >
          <motion.div
            className="glass relative w-full max-w-5xl p-6"
            initial={{ y: 16, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 16, scale: 0.98 }}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" onClick={close} className="absolute right-4 top-4 text-zinc-500 hover:text-zinc-200" aria-label="Fechar">
              <X className="h-5 w-5" />
            </button>
            <div className="mb-6 text-center">
              <Sparkles className="mx-auto mb-2 h-6 w-6 text-aether-300" />
              <h2 className="text-xl font-semibold text-white">{reason ?? "Planos e créditos"}</h2>
              <p className="mt-1 text-sm text-zinc-400">
                {balance ? (
                  <>
                    Créditos restantes: <span className="font-mono text-aether-200">{balance.remaining}/{balance.monthly}</span> · cada geração concluída
                    de SaaS, Firmware ou CAD 3D usa 1 crédito.
                  </>
                ) : (
                  "Cada geração concluída de SaaS, Firmware ou CAD 3D usa 1 crédito."
                )}
              </p>
            </div>
            <div className="mb-6 rounded-2xl border border-cyan-400/30 bg-gradient-to-r from-cyan-400/[0.06] to-aether-500/[0.08] p-4">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-white">Recarga avulsa</p>
                <p className="text-xs text-zinc-400">Créditos extras somam ao seu saldo assim que o pagamento é confirmado.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {RECHARGE_PACKS.map((pack) => (
                  <button
                    key={pack.id}
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void run(pack.id, () => startCheckout({ kind: "pack", packId: pack.id }))}
                    className={cn(
                      "flex items-center justify-between rounded-xl border px-4 py-3 text-left transition hover:border-cyan-300 disabled:opacity-60",
                      pack.highlight ? "border-cyan-300/60 bg-cyan-400/10" : "border-rim bg-void/50",
                    )}
                  >
                    <span>
                      <span className="block font-mono text-lg font-semibold text-white">+{pack.credits}</span>
                      <span className="text-[11px] text-zinc-400">créditos</span>
                    </span>
                    <span className="flex items-center gap-2 text-sm font-semibold text-cyan-200">
                      {busy === pack.id && <Loader2 className="h-4 w-4 animate-spin" />}
                      {formatCents(pack.priceCents)}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                <Lock className="h-3.5 w-3.5 text-emerald-300" /> Pagamento seguro pela Stripe ·
                <CreditCard className="h-3.5 w-3.5" /> crédito e débito (Visa, Mastercard, Elo, Amex) · Apple Pay · Google Pay · Pix · boleto
              </p>
            </div>
            <PlansGrid currentPlan={balance?.plan} onChoose={choose} busyPlan={busy?.startsWith("plan:") ? (busy.slice(5) as PlanId) : undefined} />
            {paidPlan && (
              <div className="mt-4 text-center">
                <button type="button" className="btn-ghost mx-auto" disabled={busy !== null} onClick={() => void run("portal", openBillingPortal)}>
                  {busy === "portal" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Settings2 className="h-3.5 w-3.5" />} Gerenciar assinatura (cartão, plano, cancelamento)
                </button>
              </div>
            )}
            {notice && (
              <p className={cn("mt-5 rounded-lg border px-4 py-2 text-center text-sm", notice.tone === "error" ? "border-red-500/40 bg-red-950/40 text-red-100" : "border-aether-500/40 bg-aether-500/10 text-aether-100")} role={notice.tone === "error" ? "alert" : "status"}>
                {notice.text}
              </p>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
