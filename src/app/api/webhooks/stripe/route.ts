import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { processPaidTopUp, resolvePack } from "@/lib/server/payment-webhooks";
import { serverEnv } from "@/lib/server/env";
import { getStripe } from "@/lib/server/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/stripe — Stripe events for credit top-ups (card and Pix via Checkout).
 *
 * Raw body: App Router route handlers have no body parser (the Pages Router
 * `config.api.bodyParser` option does not exist here). We read `req.text()` BEFORE anything
 * else and hand those exact bytes to `constructEvent`; calling `req.json()` would re-serialize
 * the payload and break the signature check.
 *
 * Checkout Sessions must carry `metadata.userId` and `metadata.packageId`. Pix is an async
 * method: `checkout.session.completed` arrives with payment_status "unpaid" and the credit is
 * applied on `checkout.session.async_payment_succeeded`. Idempotent per Checkout Session id.
 */

const HANDLED = new Set<Stripe.Event["type"]>(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);

export async function POST(req: Request) {
  const rawBody = await req.text();

  const stripe = getStripe();
  if (!stripe || !serverEnv.stripeWebhookSecret) {
    return NextResponse.json({ received: false, error: "Webhook Stripe não configurado." }, { status: 503 });
  }

  const signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ received: false, error: "Assinatura ausente." }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, serverEnv.stripeWebhookSecret);
  } catch {
    return NextResponse.json({ received: false, error: "Assinatura do webhook inválida." }, { status: 400 });
  }

  if (!HANDLED.has(event.type)) return NextResponse.json({ received: true, status: "ignored", event: event.type });

  const session = event.data.object as Stripe.Checkout.Session;
  if (session.payment_status !== "paid") {
    // Pix still pending: async_payment_succeeded will follow.
    return NextResponse.json({ received: true, status: "pending", event: event.type });
  }

  const userId = session.metadata?.userId ?? session.client_reference_id ?? "";
  const pack = resolvePack({
    packageId: session.metadata?.packageId,
    creditsAmount: session.metadata?.creditsAmount ? Number(session.metadata.creditsAmount) : null,
  });
  if (!userId || !pack) {
    console.error("[api/webhooks/stripe] sessão sem metadata userId/packageId", session.id);
    // 200: retrying an incomplete session would never succeed.
    return NextResponse.json({ received: true, status: "unprocessable" });
  }

  try {
    const result = await processPaidTopUp({
      paymentId: session.id,
      userId,
      pack,
      amountCents: session.amount_total,
      method: session.payment_method_types.includes("pix") ? "pix" : "card",
    });
    if (result.outcome === "rejected") {
      console.error("[api/webhooks/stripe]", session.id, result.error);
      return NextResponse.json({ received: true, status: "rejected", error: result.error });
    }
    return NextResponse.json({ received: true, status: result.outcome, creditsAdded: result.creditsAdded });
  } catch (err) {
    console.error("[api/webhooks/stripe]", err);
    // 5xx: Stripe retries for up to 3 days; idempotency prevents double crediting.
    return NextResponse.json({ received: false, error: "Falha ao aplicar a recarga." }, { status: 500 });
  }
}
