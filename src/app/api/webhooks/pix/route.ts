import { NextResponse } from "next/server";
import { z } from "zod";
import { processPaidTopUp, resolvePack, verifyWebhook } from "@/lib/server/payment-webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/pix — Pix gateway notifications (e.g. `payment.updated`, `charge.fulfilled`).
 *
 * 1. Authenticity: HMAC signature or gateway token (see verifyWebhook).
 * 2. Only APPROVED / PAID charges add credits; everything else is acknowledged and ignored.
 * 3. Metadata carries `userId` and `packageId` (or `creditsAmount`, matched to a catalogue pack).
 * 4. Idempotent per Pix transaction id: retries never credit twice. The increment is a single
 *    atomic SQL statement (credits = credits + n) run with the service role, so concurrent
 *    webhooks cannot lose updates.
 * Always answers 200 `{ received: true }` once the event is understood, so the gateway stops
 * retrying; 401 for forged requests and 5xx for transient failures (the gateway retries those).
 */

const metadataSchema = z
  .object({
    userId: z.string().max(64),
    packageId: z.string().max(40).optional(),
    creditsAmount: z.coerce.number().int().positive().optional(),
  })
  .passthrough();

const chargeSchema = z
  .object({
    id: z.string().max(120).optional(),
    txid: z.string().max(120).optional(),
    endToEndId: z.string().max(120).optional(),
    status: z.string().max(40),
    /** Paid amount in cents, or `value` in BRL as some gateways send. */
    amountCents: z.number().int().nonnegative().optional(),
    amount: z.number().int().nonnegative().optional(),
    value: z.union([z.number(), z.string()]).optional(),
    metadata: metadataSchema,
  })
  .passthrough();

const eventSchema = z
  .object({
    event: z.string().max(80).optional(),
    type: z.string().max(80).optional(),
    data: chargeSchema.optional(),
    charge: chargeSchema.optional(),
  })
  .passthrough();

const PAID_STATUSES = new Set(["APPROVED", "PAID", "COMPLETED", "CONFIRMED", "RECEIVED"]);

function paidCents(charge: z.infer<typeof chargeSchema>): number | null {
  if (typeof charge.amountCents === "number") return charge.amountCents;
  if (typeof charge.amount === "number") return charge.amount;
  if (charge.value !== undefined) {
    const brl = Number(String(charge.value).replace(",", "."));
    return Number.isFinite(brl) ? Math.round(brl * 100) : null;
  }
  return null;
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  const auth = verifyWebhook(rawBody, req.headers);
  if (!auth.ok) return NextResponse.json({ received: false, error: auth.error }, { status: auth.status });

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ received: false, error: "JSON inválido." }, { status: 400 });
  }

  const parsed = eventSchema.safeParse(json);
  const charge = parsed.success ? (parsed.data.data ?? parsed.data.charge) : undefined;
  if (!parsed.success || !charge) {
    return NextResponse.json({ received: false, error: "Evento Pix sem dados de cobrança." }, { status: 400 });
  }

  const eventName = parsed.data.event ?? parsed.data.type ?? "unknown";
  const status = charge.status.toUpperCase();
  if (!PAID_STATUSES.has(status)) {
    // Pending, expired, refunded…: acknowledge so the gateway does not retry.
    return NextResponse.json({ received: true, status: "ignored", event: eventName, paymentStatus: status });
  }

  const paymentId = charge.txid ?? charge.id ?? charge.endToEndId;
  if (!paymentId) return NextResponse.json({ received: false, error: "ID da transação Pix ausente." }, { status: 400 });

  const pack = resolvePack({ packageId: charge.metadata.packageId, creditsAmount: charge.metadata.creditsAmount });
  if (!pack) return NextResponse.json({ received: false, error: "Pacote de créditos desconhecido." }, { status: 422 });

  try {
    const result = await processPaidTopUp({
      paymentId,
      userId: charge.metadata.userId,
      pack,
      amountCents: paidCents(charge),
      method: "pix",
    });
    if (result.outcome === "rejected") {
      return NextResponse.json({ received: false, error: result.error }, { status: result.status });
    }
    return NextResponse.json({ received: true, status: result.outcome, creditsAdded: result.creditsAdded, balance: result.balance });
  } catch (err) {
    console.error("[api/webhooks/pix]", err);
    return NextResponse.json({ received: false, error: "Falha ao aplicar a recarga." }, { status: 500 });
  }
}
