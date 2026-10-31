"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Zap } from "lucide-react";
import type { PlanId } from "@/lib/billing/plans";
import { useCredits } from "@/lib/store/credits";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

interface CreditsRowPayload {
  plan: PlanId;
  credits_remaining: number;
  credits_monthly: number;
}

/** Navbar counter: "Créditos restantes: X/Y". Clicking opens the plans modal. */
export function CreditsBadge() {
  const balance = useCredits((s) => s.balance);
  const refresh = useCredits((s) => s.refresh);
  const openUpgrade = useCredits((s) => s.openUpgrade);
  const upgradeOpen = useCredits((s) => s.upgradeOpen);
  const notice = useCredits((s) => s.notice);
  const clearNotice = useCredits((s) => s.clearNotice);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Live balance: the user's own row streams in through Supabase Realtime (RLS-filtered),
  // so a confirmed recharge unlocks the platform without a reload.
  useEffect(() => {
    const supabase = createClient();
    if (!supabase) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    void supabase.auth.getUser().then(({ data }) => {
      if (cancelled || !data.user) return;
      const channel = supabase
        .channel(`credits-${data.user.id}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "user_credits", filter: `user_id=eq.${data.user.id}` },
          (payload) => {
            const row = payload.new as Partial<CreditsRowPayload>;
            if (typeof row.credits_remaining === "number" && typeof row.credits_monthly === "number" && row.plan) {
              useCredits.getState().setBalance({ plan: row.plan, remaining: row.credits_remaining, monthly: row.credits_monthly });
            }
          },
        )
        .subscribe();
      cleanup = () => void supabase.removeChannel(channel);
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  // Fallback while the plans modal is open (payment in progress): poll the balance.
  useEffect(() => {
    if (!upgradeOpen) return;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [upgradeOpen, refresh]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(clearNotice, 5000);
    return () => clearTimeout(timer);
  }, [notice, clearNotice]);

  if (!balance) return null;
  const empty = balance.remaining <= 0;
  const low = !empty && balance.remaining / Math.max(1, balance.monthly) <= 0.2;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => openUpgrade()}
        title="Ver planos, recargas e créditos"
        className={cn(
          "flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] transition",
          empty
            ? "border-red-500/50 bg-red-500/10 text-red-200"
            : low
              ? "border-amber-400/50 bg-amber-400/10 text-amber-200"
              : "border-aether-500/40 bg-aether-500/10 text-aether-100 hover:border-aether-400",
        )}
      >
        <Zap className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Créditos restantes:</span>
        <span className="font-semibold">
          {balance.remaining}/{balance.monthly}
        </span>
      </button>
      <AnimatePresence>
        {notice && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            role="status"
            className="absolute right-0 top-full z-50 mt-2 flex w-max max-w-xs items-center gap-2 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-100 shadow-glow backdrop-blur"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" /> {notice}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
