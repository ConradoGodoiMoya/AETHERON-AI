import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { handleStripeEvent } from "@/lib/server/billing";
import { serverEnv } from "@/lib/server/env";
import { getStripe } from "@/lib/server/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/stripe — eventos de cobrança.
 *
 * checkout.session.completed / async_payment_succeeded  recarga paga (cartão, carteiras, Pix, boleto)
 * payment_intent.succeeded                              mesma recarga, pela PaymentIntent (idempotente)
 * invoice.payment_succeeded                             ciclo pago de assinatura → plano e cota
 * customer.subscription.updated / deleted               status da assinatura / volta ao plano free
 *
 * Corpo cru: o App Router não tem body parser; lemos `req.text()` antes de tudo e passamos os
 * bytes exatos ao `constructEvent` com o cabeçalho `stripe-signature`.
 * Respostas: 400 para assinatura inválida, 200 para eventos entendidos (inclusive duplicados ou
 * ignorados) e 500 para falhas transitórias — a Stripe reenvia por até 3 dias.
 */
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

  try {
    const outcome = await handleStripeEvent(event);
    return NextResponse.json({ received: true, event: event.type, ...outcome });
  } catch (err) {
    console.error("[api/webhooks/stripe]", event.type, event.id, err);
    return NextResponse.json({ received: false, error: "Falha ao processar o evento." }, { status: 500 });
  }
}
