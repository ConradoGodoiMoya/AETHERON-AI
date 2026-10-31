"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Bot, Cpu, LayoutTemplate, LogOut } from "lucide-react";
import { CreditsBadge } from "@/components/billing/CreditsBadge";
import { UpgradeModal } from "@/components/billing/UpgradeModal";
import { BrandSymbol, BrandWordmark } from "@/components/brand/Brand";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";

const DIVISIONS = [
  { href: "/studio", label: "Criar IA", sub: "AI Studio", icon: Bot, highlight: false },
  { href: "/os", label: "Criar SaaS", sub: "Aetheron OS", icon: LayoutTemplate, highlight: false },
  { href: "/robotics", label: "Criar Robôs", sub: "Robótica 3D", icon: Cpu, highlight: true },
] as const;

/** Shared top bar for every division: brand, division switcher, page-specific actions, account. */
export function AppHeader({ actions, account }: { actions?: React.ReactNode; account?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();

  async function signOut() {
    await getBrowserSupabase()?.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-rim/70 bg-void/60 px-4 py-2.5 backdrop-blur-xl">
      <div className="flex items-center gap-4">
        <Link href="/dashboard" className="flex items-center gap-2.5" title="Painel">
          <BrandSymbol size={28} />
          <BrandWordmark className="hidden text-xs text-zinc-100 sm:inline-flex" />
        </Link>

        <nav className="flex items-center gap-1 rounded-xl border border-rim/70 bg-panel/60 p-1" aria-label="Divisões">
          {DIVISIONS.map((d) => {
            const active = pathname.startsWith(d.href);
            return (
              <Link
                key={d.href}
                href={d.href}
                className={cn(
                  "relative flex items-center gap-2 rounded-lg px-2.5 py-1 text-xs transition",
                  active ? "text-zinc-100" : d.highlight ? "text-amber-200 hover:text-amber-100" : "text-zinc-500 hover:text-zinc-300",
                  // The robotics tab calls attention when it is not the current page.
                  d.highlight && !active && "robotics-glow ring-1 ring-amber-400/40",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="division-pill"
                    className={cn(
                      "absolute inset-0 rounded-lg",
                      d.highlight ? "bg-amber-400/15 ring-1 ring-amber-400/50" : "bg-aether-500/20 ring-1 ring-aether-500/40",
                    )}
                  />
                )}
                <d.icon className={cn("relative h-3.5 w-3.5", d.highlight && "text-amber-300")} />
                <span className="relative font-medium">{d.label}</span>
                <span className="relative hidden font-mono text-[9px] uppercase tracking-wider text-aether-300/70 lg:inline">{d.sub}</span>
                {d.highlight && (
                  <span className="relative rounded bg-gradient-to-r from-amber-400 to-orange-500 px-1 py-px font-mono text-[8px] font-bold uppercase tracking-wider text-black">
                    Novo
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {actions}
        <CreditsBadge />
        {account === null ? (
          <span className="rounded-md border border-signal-warn/30 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-signal-warn">
            Modo local
          </span>
        ) : account ? (
          <>
            <span className="hidden max-w-[160px] truncate font-mono text-[11px] text-zinc-500 md:inline">{account}</span>
            <button type="button" className="btn-ghost" onClick={() => void signOut()} title="Sair">
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </>
        ) : null}
      </div>
      <UpgradeModal />
    </header>
  );
}
