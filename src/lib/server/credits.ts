import "server-only";
import { FREE_TRIAL_CREDITS, type CreditBalance, type PlanId } from "@/lib/billing/plans";
import type { AuthContext } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Credit balance service. Reads and writes go through the service-role client and the
 * admin_* database functions: the browser can SELECT its own row but can never change it
 * (see supabase/migrations/0004_credits_service_role.sql).
 */

export class NoCreditsError extends Error {
  constructor() {
    super("Seus créditos acabaram. Faça uma recarga ou upgrade de plano para continuar gerando.");
  }
}

/**
 * Local (no-Supabase, dev-only) mode has no database: keep a per-process balance so the
 * credit flow — counter, block at zero, recharge, upgrade modal — can be exercised end to end.
 * Stored on globalThis because each API route is bundled separately and would otherwise
 * get its own copy of this module.
 */
const LOCAL_KEY = Symbol.for("aetheron.localCredits");
const LOCAL_PAYMENTS_KEY = Symbol.for("aetheron.localPayments");
const globalStore = globalThis as typeof globalThis & { [LOCAL_KEY]?: CreditBalance; [LOCAL_PAYMENTS_KEY]?: Set<string> };
// AETHERON_LOCAL_CREDITS (dev only) sets the starting balance, e.g. 1 to test the zero-credit block.
const localStart = Math.max(0, Number(process.env.AETHERON_LOCAL_CREDITS ?? FREE_TRIAL_CREDITS) || 0);
const localBalance: CreditBalance = (globalStore[LOCAL_KEY] ??= { plan: "free", remaining: localStart, monthly: FREE_TRIAL_CREDITS });
const localPayments: Set<string> = (globalStore[LOCAL_PAYMENTS_KEY] ??= new Set());

/** User id used for local-mode recharges (there is no auth.users row in that mode). */
export const LOCAL_USER_ID = "local";

interface CreditsRow {
  plan: PlanId;
  credits_monthly: number;
  credits_remaining: number;
}

async function adminBalance(userId: string): Promise<CreditBalance> {
  const { data, error } = await getSupabaseAdmin().rpc("admin_ensure_user_credits", { p_user_id: userId }).single<CreditsRow>();
  if (error || !data) throw new Error(error?.message ?? "Falha ao ler créditos.");
  return { plan: data.plan, remaining: data.credits_remaining, monthly: data.credits_monthly };
}

export async function getCredits(auth: AuthContext): Promise<CreditBalance> {
  if (auth.mode === "local") return { ...localBalance };
  return adminBalance(auth.user.id);
}

/** Debits one credit atomically (service role) and returns the new balance. */
export async function consumeCredit(auth: AuthContext, reason: string, reference: string | null): Promise<CreditBalance> {
  if (auth.mode === "local") {
    if (localBalance.remaining <= 0) throw new NoCreditsError();
    localBalance.remaining -= 1;
    return { ...localBalance };
  }
  const { error } = await getSupabaseAdmin().rpc("admin_consume_credit", {
    p_user_id: auth.user.id,
    p_reason: reason,
    p_reference: reference,
  });
  if (error) {
    if (/no_credits/.test(error.message)) throw new NoCreditsError();
    throw new Error(error.message);
  }
  return adminBalance(auth.user.id);
}

/** How a top-up was paid (Apple Pay / Google Pay are recorded as "wallet"). */
export type PaymentMethodKind = "pix" | "card" | "boleto" | "wallet";

export interface RechargeInput {
  paymentId: string;
  userId: string;
  packageId: string;
  credits: number;
  amountCents: number;
  method: PaymentMethodKind;
}

/**
 * Adds a confirmed top-up: credits = credits + pack size. Idempotent per paymentId
 * (payment providers retry webhooks). `applied: false` means it was already processed.
 */
export async function applyRecharge(input: RechargeInput, localMode: boolean): Promise<{ applied: boolean; balance: CreditBalance | null }> {
  if (localMode) {
    if (localPayments.has(input.paymentId)) return { applied: false, balance: { ...localBalance } };
    localPayments.add(input.paymentId);
    localBalance.remaining += input.credits;
    return { applied: true, balance: { ...localBalance } };
  }
  const { data, error } = await getSupabaseAdmin().rpc("admin_apply_recharge", {
    p_payment_id: input.paymentId,
    p_user_id: input.userId,
    p_package_id: input.packageId,
    p_credits: input.credits,
    p_amount_cents: input.amountCents,
    p_method: input.method,
  });
  if (error) throw new Error(error.message);
  const applied = typeof data === "number";
  return { applied, balance: await adminBalance(input.userId) };
}
