import { NextResponse } from "next/server";
import { z } from "zod";
import { processPaidTopUp, resolvePack, verifyWebhook } from "@/lib/server/payment-webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/credits/recharge — generic payment webhook (Pix / card) for one-off credit top-ups.
 *
 * Server-to-server only: authenticated by an HMAC-SHA256 signature of the raw body
 * (`x-aetheron-signature: sha256=<hex>`, secret CREDITS_WEBHOOK_SECRET). The amount of
 * credits comes from the server-side pack catalogue, never from the payload, and each
 * paymentId is applied at most once (providers retry webhooks).
 */

const payloadSchema = z.object({
  event: z.string(),
  paymentId: z.string().min(4).max(120),
  userId: z.string().max(64),
  packageId: z.enum(["credits_20", "credits_50", "credits_120"]),
  amountCents: z.number().int().nonnegative(),
  method: z.enum(["pix", "card"]),
});

export async function POST(req: Request) {
  const rawBody = await req.text();
  const auth = verifyWebhook(rawBody, req.headers);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload inválido", issues: parsed.error.flatten() }, { status: 400 });
  }
  const event = parsed.data;

  // Only confirmed payments add credits; other events (pending, failed, refunded) are acknowledged.
  if (event.event !== "payment.confirmed") {
    return NextResponse.json({ status: "ignored", event: event.event });
  }

  const pack = resolvePack({ packageId: event.packageId });
  if (!pack) return NextResponse.json({ error: "Pacote desconhecido." }, { status: 400 });

  try {
    const result = await processPaidTopUp({
      paymentId: event.paymentId,
      userId: event.userId,
      pack,
      amountCents: event.amountCents,
      method: event.method,
    });
    if (result.outcome === "rejected") return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ status: result.outcome, creditsAdded: result.creditsAdded, balance: result.balance });
  } catch (err) {
    console.error("[api/credits/recharge]", err);
    // 5xx makes the provider retry later; idempotency prevents double crediting.
    return NextResponse.json({ error: "Falha ao aplicar a recarga." }, { status: 500 });
  }
}
