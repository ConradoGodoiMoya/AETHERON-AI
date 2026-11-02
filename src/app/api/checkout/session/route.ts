import { NextResponse } from "next/server";
import { BillingError, checkoutItemSchema, createCheckoutSession } from "@/lib/server/billing";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/checkout/session — cria a página de pagamento da Stripe.
 * Corpo: {"kind":"pack","packId":"credits_50"} ou {"kind":"plan","planId":"starter"}.
 * O usuário vem da sessão do Supabase (nunca do corpo); preços vêm do catálogo do servidor.
 * Resposta: { success: true, data: { url } } ou { success: false, error }.
 */
export async function POST(req: Request) {
  const auth = await resolveAuth();
  if (!auth || auth.mode !== "authenticated") {
    return NextResponse.json({ success: false, error: auth?.mode === "local" ? "Pagamentos exigem login (modo local sem Supabase)." : "Faça login para continuar." }, { status: 401 });
  }

  const origin = new URL(req.url).origin;
  if (req.headers.get("origin") && req.headers.get("origin") !== origin) {
    return NextResponse.json({ success: false, error: "Origem inválida." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "JSON inválido." }, { status: 400 });
  }
  const parsed = checkoutItemSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ success: false, error: "Item de compra inválido." }, { status: 400 });

  try {
    const url = await createCheckoutSession({ userId: auth.user.id, email: auth.user.email, item: parsed.data, origin });
    return NextResponse.json({ success: true, data: { url } });
  } catch (err) {
    if (err instanceof BillingError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error("[api/checkout/session]", err);
    return NextResponse.json({ success: false, error: "Não foi possível iniciar o pagamento. Tente novamente." }, { status: 502 });
  }
}
