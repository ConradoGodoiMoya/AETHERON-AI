import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { formatPrice, PLANS, type PlanId } from "@/lib/billing/plans";
import { cn } from "@/lib/utils";

/** Pricing cards, used on the landing page and inside the upgrade modal. */
export function PlansGrid({
  currentPlan,
  onChoose,
  ctaHref,
  busyPlan,
}: {
  currentPlan?: PlanId;
  /** Modal mode: called when a plan button is clicked. */
  onChoose?: (plan: PlanId) => void;
  /** Landing mode: plan buttons link here (e.g. /register). */
  ctaHref?: string;
  /** Plan whose checkout is being created (shows a spinner and locks the buttons). */
  busyPlan?: PlanId;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {PLANS.map((plan) => {
        const current = plan.id === currentPlan;
        const label = current ? "Plano atual" : plan.priceBrl === null ? "Falar com vendas" : plan.priceBrl === 0 ? "Começar grátis" : "Assinar";
        const buttonClass = cn(
          "mt-5 inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition",
          plan.highlight
            ? "bg-gradient-to-r from-cyan-400 via-aether-500 to-fuchsia-500 text-white shadow-[0_0_24px_-4px_rgba(139,92,246,0.8)] hover:brightness-110"
            : "border border-rim bg-white/[0.03] text-zinc-100 hover:border-aether-500/60",
          current && "pointer-events-none opacity-50",
        );
        return (
          <div
            key={plan.id}
            className={cn(
              "relative flex flex-col rounded-2xl border bg-panel/70 p-5 backdrop-blur",
              plan.highlight ? "border-aether-500/70 shadow-glow-strong" : "border-rim",
            )}
          >
            {plan.highlight && (
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-cyan-400 to-aether-500 px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                Mais popular
              </span>
            )}
            <p className="text-sm font-semibold text-zinc-100">{plan.name}</p>
            <p className="text-xs text-zinc-500">{plan.tagline}</p>
            <p className="mt-4 flex items-baseline gap-1">
              <span className="text-3xl font-bold text-white">{formatPrice(plan)}</span>
              {plan.priceBrl !== null && plan.priceBrl > 0 && <span className="text-xs text-zinc-500">/mês</span>}
            </p>
            {plan.monthlyCredits !== null && (
              <p className="mt-1 font-mono text-[11px] text-aether-300">{plan.monthlyCredits} créditos / mês</p>
            )}
            <ul className="mt-4 flex-1 space-y-2">
              {plan.features.map((f) => (
                <li key={f} className="flex gap-2 text-xs text-zinc-300">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" /> {f}
                </li>
              ))}
            </ul>
            {onChoose ? (
              <button type="button" className={buttonClass} onClick={() => onChoose(plan.id)} disabled={current || busyPlan !== undefined}>
                {busyPlan === plan.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {label}
              </button>
            ) : (
              <Link href={ctaHref ?? "/register"} className={buttonClass}>
                {label}
              </Link>
            )}
          </div>
        );
      })}
    </div>
  );
}
