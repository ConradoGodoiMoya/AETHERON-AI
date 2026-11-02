import "server-only";
import type Stripe from "stripe";
import { z } from "zod";
import { PLANS, RECHARGE_PACKS, type PlanId } from "@/lib/billing/plans";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { PaymentMethodKind } from "./credits";
import { processPaidTopUp, resolvePack } from "./payment-webhooks";
import { getStripe } from "./stripe";

/**
 * Cobrança Stripe do Aetheron OS.
 *  - Checkout hospedado pela Stripe, com os métodos habilitados no painel (cartão de crédito e
 *    débito, Apple Pay, Google Pay, Pix e boleto): o navegador nunca vê dados de pagamento.
 *  - Pacotes de créditos (mode=payment) e planos mensais (mode=subscription), preços sempre do
 *    catálogo do servidor.
 *  - Webhook idempotente: cada event.id é registrado uma vez; cada pagamento/fatura credita uma vez.
 */

export const checkoutItemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pack"), packId: z.enum(["credits_20", "credits_50", "credits_120"]) }),
  z.object({ kind: z.literal("plan"), planId: z.enum(["starter", "pro"]) }),
]);
export type CheckoutItem = z.infer<typeof checkoutItemSchema>;

export class BillingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function requireStripe(): Stripe {
  const stripe = getStripe();
  if (!stripe) throw new BillingError("Pagamentos indisponíveis: STRIPE_SECRET_KEY não configurada.", 503);
  return stripe;
}

const planById = (id: PlanId) => PLANS.find((p) => p.id === id);

/** Stripe customer of a user, created on first checkout and stored in billing_customers. */
async function customerFor(userId: string, email: string | undefined): Promise<string> {
  const admin = getSupabaseAdmin();
  const { data } = await admin.from("billing_customers").select("stripe_customer_id").eq("user_id", userId).maybeSingle<{ stripe_customer_id: string }>();
  if (data?.stripe_customer_id) return data.stripe_customer_id;
  const customer = await requireStripe().customers.create({ email, metadata: { userId } }, { idempotencyKey: `customer-${userId}` });
  const { error } = await admin.from("billing_customers").upsert({ user_id: userId, stripe_customer_id: customer.id });
  if (error) throw new BillingError("Falha ao registrar o cliente de pagamento.", 500);
  return customer.id;
}

export async function createCheckoutSession(input: { userId: string; email?: string; item: CheckoutItem; origin: string }): Promise<string> {
  const stripe = requireStripe();
  const customer = await customerFor(input.userId, input.email);
  const success = `${input.origin}/dashboard?checkout=success`;
  const cancel = `${input.origin}/dashboard?checkout=cancel`;

  if (input.item.kind === "pack") {
    const packId = input.item.packId;
    const pack = RECHARGE_PACKS.find((p) => p.id === packId);
    if (!pack) throw new BillingError("Pacote desconhecido.", 400);
    const metadata = { userId: input.userId, kind: "pack", packageId: pack.id };
    // payment_method_types omitted on purpose: Checkout shows every method enabled in the Stripe
    // dashboard for BRL (card, Apple Pay, Google Pay, Pix, boleto).
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer,
      client_reference_id: input.userId,
      locale: "pt-BR",
      line_items: [{ quantity: 1, price_data: { currency: "brl", unit_amount: pack.priceCents, product_data: { name: `Aetheron OS · ${pack.credits} créditos`, description: "Recarga avulsa de créditos" } } }],
      metadata,
      payment_intent_data: { metadata, description: `Recarga ${pack.credits} créditos` },
      success_url: success,
      cancel_url: cancel,
    });
    if (!session.url) throw new BillingError("A Stripe não retornou a página de pagamento.", 502);
    return session.url;
  }

  const plan = planById(input.item.planId);
  if (!plan || plan.priceBrl === null || plan.monthlyCredits === null) throw new BillingError("Plano indisponível para assinatura.", 400);
  const active = await getSupabaseAdmin()
    .from("subscriptions")
    .select("stripe_subscription_id")
    .eq("user_id", input.userId)
    .in("status", ["active", "trialing", "past_due"])
    .limit(1);
  if ((active.data ?? []).length > 0) throw new BillingError("Você já tem uma assinatura ativa. Use “Gerenciar assinatura” para trocar de plano.", 409);

  const metadata = { userId: input.userId, kind: "plan", planId: plan.id };
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: input.userId,
    locale: "pt-BR",
    line_items: [
      {
        quantity: 1,
        price_data: { currency: "brl", unit_amount: plan.priceBrl * 100, recurring: { interval: "month" }, product_data: { name: `Aetheron OS · Plano ${plan.name}`, description: `${plan.monthlyCredits} créditos por mês` } },
      },
    ],
    metadata,
    subscription_data: { metadata },
    success_url: success,
    cancel_url: cancel,
  });
  if (!session.url) throw new BillingError("A Stripe não retornou a página de pagamento.", 502);
  return session.url;
}

/** Stripe Billing Portal: change card, cancel or switch plan. */
export async function createPortalSession(userId: string, origin: string): Promise<string> {
  const { data } = await getSupabaseAdmin().from("billing_customers").select("stripe_customer_id").eq("user_id", userId).maybeSingle<{ stripe_customer_id: string }>();
  if (!data) throw new BillingError("Nenhuma assinatura encontrada para esta conta.", 404);
  const portal = await requireStripe().billingPortal.sessions.create({ customer: data.stripe_customer_id, return_url: `${origin}/dashboard` });
  return portal.url;
}

// ── Webhook ───────────────────────────────────────────────────────

export type WebhookOutcome = { status: "applied" | "duplicate" | "ignored" | "pending" | "recorded"; detail?: string };

const localMode = () => !isSupabaseConfigured() && process.env.NODE_ENV !== "production";

/** Actual method used for a payment (wallets are cards with a wallet attached). */
async function methodOf(paymentIntentId: string): Promise<PaymentMethodKind> {
  try {
    const pi = await requireStripe().paymentIntents.retrieve(paymentIntentId, { expand: ["payment_method"] });
    const pm = pi.payment_method as Stripe.PaymentMethod | null;
    if (pm?.type === "pix") return "pix";
    if (pm?.type === "boleto") return "boleto";
    if (pm?.type === "card" && pm.card?.wallet) return "wallet";
  } catch {
    // Method is informative only; fall back to card.
  }
  return "card";
}

async function grantPack(paymentIntentId: string, metadata: Stripe.Metadata | null, amountCents: number | null): Promise<WebhookOutcome> {
  if (metadata?.kind !== "pack") return { status: "ignored", detail: "pagamento sem pacote de créditos" };
  const pack = resolvePack({ packageId: metadata.packageId });
  if (!metadata.userId || !pack) return { status: "ignored", detail: "metadata incompleta" };
  const result = await processPaidTopUp({ paymentId: paymentIntentId, userId: metadata.userId, pack, amountCents, method: localMode() ? "card" : await methodOf(paymentIntentId) });
  if (result.outcome === "rejected") return { status: "ignored", detail: result.error };
  return { status: result.outcome, detail: `${result.creditsAdded} créditos` };
}

/** Period end: on the subscription up to API 2025-02, on its items from 2025-03 on. */
function periodEnd(sub: Stripe.Subscription): string | null {
  const items = (sub as unknown as { items?: { data?: { current_period_end?: number }[] } }).items?.data ?? [];
  const seconds = sub.current_period_end ?? items.map((i) => i.current_period_end).find((v): v is number => typeof v === "number");
  return seconds ? new Date(seconds * 1000).toISOString() : null;
}

async function upsertSubscription(sub: Stripe.Subscription): Promise<void> {
  const userId = sub.metadata.userId;
  const plan = sub.metadata.planId;
  if (!userId || !plan || localMode()) return;
  const { error } = await getSupabaseAdmin()
    .from("subscriptions")
    .upsert({
      stripe_subscription_id: sub.id,
      user_id: userId,
      plan,
      status: sub.status,
      current_period_end: periodEnd(sub),
      cancel_at_period_end: sub.cancel_at_period_end,
      updated_at: new Date().toISOString(),
    });
  if (error) throw new Error(error.message);
}

/**
 * Subscription of an invoice in any webhook API version: up to 2025-02 it is `invoice.subscription`;
 * from 2025-03 ("basil") on it moved to `invoice.parent.subscription_details.subscription` and the
 * invoice lines. Webhook endpoints send payloads in their own API version, not the SDK's.
 */
function invoiceSubscription(invoice: Stripe.Invoice): string | Stripe.Subscription | null {
  if (invoice.subscription) return invoice.subscription;
  const loose = invoice as unknown as {
    parent?: { subscription_details?: { subscription?: string | null } | null } | null;
    lines?: { data?: { parent?: { subscription_item_details?: { subscription?: string | null } | null } | null; subscription?: string | null }[] };
  };
  return (
    loose.parent?.subscription_details?.subscription ??
    loose.lines?.data?.map((l) => l.parent?.subscription_item_details?.subscription ?? l.subscription).find((s): s is string => !!s) ??
    null
  );
}

async function applyInvoice(invoice: Stripe.Invoice): Promise<WebhookOutcome> {
  const subRef = invoiceSubscription(invoice);
  if (!subRef) return { status: "ignored", detail: "fatura sem assinatura" };
  const sub = typeof subRef === "string" ? await requireStripe().subscriptions.retrieve(subRef) : subRef;
  const userId = sub.metadata.userId;
  const plan = planById(sub.metadata.planId as PlanId);
  if (!userId || !plan?.monthlyCredits) return { status: "ignored", detail: "assinatura sem metadata" };
  if (localMode()) return { status: "ignored", detail: "assinaturas exigem o Supabase" };
  await upsertSubscription(sub);
  const { data, error } = await getSupabaseAdmin().rpc("admin_apply_subscription_invoice", {
    p_invoice_id: invoice.id,
    p_user_id: userId,
    p_plan: plan.id,
    p_monthly: plan.monthlyCredits,
    p_amount_cents: invoice.amount_paid,
  });
  if (error) throw new Error(error.message);
  return typeof data === "number" ? { status: "applied", detail: `plano ${plan.name}: saldo ${data}` } : { status: "duplicate" };
}

async function endSubscription(sub: Stripe.Subscription): Promise<WebhookOutcome> {
  const userId = sub.metadata.userId;
  if (!userId || localMode()) return { status: "ignored" };
  await upsertSubscription(sub);
  const { error } = await getSupabaseAdmin().rpc("admin_end_subscription", { p_user_id: userId, p_subscription_id: sub.id });
  if (error) throw new Error(error.message);
  return { status: "applied", detail: "assinatura encerrada, plano free" };
}

async function dispatch(event: Stripe.Event): Promise<WebhookOutcome> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      if (session.mode === "subscription") {
        if (session.subscription) await upsertSubscription(typeof session.subscription === "string" ? await requireStripe().subscriptions.retrieve(session.subscription) : session.subscription);
        return { status: "recorded", detail: "assinatura registrada; créditos na fatura paga" };
      }
      // Pix and boleto complete the session unpaid; credits come with async_payment_succeeded.
      if (session.payment_status !== "paid") return { status: "pending", detail: "aguardando compensação (Pix/boleto)" };
      const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
      if (!pi) return { status: "ignored", detail: "sessão sem pagamento" };
      // Same reference (PaymentIntent id) as payment_intent.succeeded → credited once.
      return grantPack(pi, session.metadata, session.amount_total);
    }
    case "payment_intent.succeeded": {
      const pi = event.data.object;
      return grantPack(pi.id, pi.metadata, pi.amount_received);
    }
    case "invoice.payment_succeeded":
      return applyInvoice(event.data.object);
    case "customer.subscription.updated":
      await upsertSubscription(event.data.object);
      return { status: "recorded" };
    case "customer.subscription.deleted":
      return endSubscription(event.data.object);
    default:
      return { status: "ignored", detail: event.type };
  }
}

/**
 * Processes an event exactly once. The event id is stored before processing; if processing
 * fails, the record is removed so Stripe's automatic retry runs it again.
 */
export async function handleStripeEvent(event: Stripe.Event): Promise<WebhookOutcome> {
  if (localMode()) return dispatch(event);
  const admin = getSupabaseAdmin();
  const { error } = await admin.from("stripe_events").insert({ id: event.id, type: event.type });
  if (error) {
    if (error.code === "23505") return { status: "duplicate", detail: "evento já processado" };
    throw new Error(error.message);
  }
  try {
    return await dispatch(event);
  } catch (err) {
    await admin.from("stripe_events").delete().eq("id", event.id);
    throw err;
  }
}
