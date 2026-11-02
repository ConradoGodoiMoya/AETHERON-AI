import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { RECHARGE_PACKS, type CreditBalance, type RechargePack } from "@/lib/billing/plans";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { applyRecharge, LOCAL_USER_ID, type PaymentMethodKind } from "./credits";
import { serverEnv } from "./env";

/**
 * Shared logic of the payment webhooks (/api/webhooks/pix, /api/credits/recharge):
 * authenticity check, server-side pack resolution and idempotent crediting.
 */

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

export type WebhookAuth = { ok: true } | { ok: false; status: 401 | 503; error: string };

/**
 * Accepts either
 *  - an HMAC-SHA256 of the raw body with CREDITS_WEBHOOK_SECRET in `x-aetheron-signature`
 *    or `x-signature` (`sha256=<hex>` or bare hex), or
 *  - the gateway's static token (PIX_WEBHOOK_TOKEN) in `x-webhook-token` / `authorization: Bearer`.
 */
export function verifyWebhook(rawBody: string, headers: Headers): WebhookAuth {
  const secret = serverEnv.creditsWebhookSecret;
  const token = process.env.PIX_WEBHOOK_TOKEN ?? "";
  if (!secret && !token) {
    return { ok: false, status: 503, error: "Webhook de pagamento não configurado (CREDITS_WEBHOOK_SECRET ou PIX_WEBHOOK_TOKEN)." };
  }

  if (secret) {
    const header = headers.get("x-aetheron-signature") ?? headers.get("x-signature");
    const hex = header?.replace(/^sha256=/, "") ?? "";
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      const expected = createHmac("sha256", secret).update(rawBody).digest();
      if (safeEqual(Buffer.from(hex, "hex"), expected)) return { ok: true };
    }
  }

  if (token) {
    const received = headers.get("x-webhook-token") ?? headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (received && safeEqual(Buffer.from(received), Buffer.from(token))) return { ok: true };
  }

  return { ok: false, status: 401, error: "Assinatura do webhook inválida." };
}

/** The credits granted always come from the server catalogue, never from a free-form number. */
export function resolvePack(input: { packageId?: string | null; creditsAmount?: number | null }): RechargePack | null {
  if (input.packageId) return RECHARGE_PACKS.find((p) => p.id === input.packageId) ?? null;
  if (typeof input.creditsAmount === "number") return RECHARGE_PACKS.find((p) => p.credits === input.creditsAmount) ?? null;
  return null;
}

export type TopUpResult =
  | { outcome: "applied" | "duplicate"; creditsAdded: number; balance: CreditBalance | null }
  | { outcome: "rejected"; status: 400 | 422; error: string };

/** Validates a paid top-up against the catalogue and credits it exactly once per payment id. */
export async function processPaidTopUp(input: {
  paymentId: string;
  userId: string;
  pack: RechargePack;
  /** Amount actually paid, when the gateway reports it; must match the pack price. */
  amountCents: number | null;
  method: PaymentMethodKind;
}): Promise<TopUpResult> {
  if (input.amountCents !== null && input.amountCents !== input.pack.priceCents) {
    return { outcome: "rejected", status: 422, error: "Valor pago não corresponde ao pacote." };
  }

  // Local development mode has no auth.users table: only the local balance can be recharged.
  const localMode = !isSupabaseConfigured() && process.env.NODE_ENV !== "production";
  const validUser = localMode ? input.userId === LOCAL_USER_ID : z.string().uuid().safeParse(input.userId).success;
  if (!validUser) return { outcome: "rejected", status: 400, error: "userId inválido." };

  const result = await applyRecharge(
    {
      paymentId: input.paymentId,
      userId: input.userId,
      packageId: input.pack.id,
      credits: input.pack.credits,
      amountCents: input.amountCents ?? input.pack.priceCents,
      method: input.method,
    },
    localMode,
  );
  return { outcome: result.applied ? "applied" : "duplicate", creditsAdded: result.applied ? input.pack.credits : 0, balance: result.balance };
}
