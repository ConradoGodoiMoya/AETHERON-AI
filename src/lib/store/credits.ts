"use client";

import { create } from "zustand";
import type { CreditBalance } from "@/lib/billing/plans";

interface CreditsState {
  balance: CreditBalance | null;
  upgradeOpen: boolean;
  /** Why the upgrade modal opened (e.g. a blocked generation). */
  upgradeReason: string | null;
  /** True when the modal was opened because the user ran out (it auto-closes on top-up). */
  blocked: boolean;
  /** Short-lived confirmation, e.g. "+50 créditos". */
  notice: string | null;
  refresh: () => Promise<void>;
  setBalance: (balance: CreditBalance) => void;
  openUpgrade: (reason?: string) => void;
  closeUpgrade: () => void;
  clearNotice: () => void;
}

/** App-wide credit balance: shown in the navbar and updated live after generations and top-ups. */
export const useCredits = create<CreditsState>()((set, get) => ({
  balance: null,
  upgradeOpen: false,
  upgradeReason: null,
  blocked: false,
  notice: null,
  refresh: async () => {
    const res = await fetch("/api/credits", { cache: "no-store" });
    if (res.ok) get().setBalance((await res.json()) as CreditBalance);
  },
  setBalance: (balance) => {
    const previous = get().balance;
    const gained = previous ? balance.remaining - previous.remaining : 0;
    if (balance.remaining <= 0) {
      set({ balance, upgradeOpen: true, blocked: true, upgradeReason: "Você usou todos os seus créditos" });
      return;
    }
    // A top-up landed: release the platform immediately.
    if (gained > 0 && previous && previous.remaining <= 0) {
      set({ balance, upgradeOpen: false, blocked: false, upgradeReason: null, notice: `+${gained} créditos liberados. Pode continuar gerando!` });
      return;
    }
    set({ balance, ...(gained > 0 ? { notice: `+${gained} créditos adicionados` } : {}) });
  },
  openUpgrade: (reason) => set({ upgradeOpen: true, upgradeReason: reason ?? null }),
  closeUpgrade: () => set({ upgradeOpen: false, upgradeReason: null }),
  clearNotice: () => set({ notice: null }),
}));
