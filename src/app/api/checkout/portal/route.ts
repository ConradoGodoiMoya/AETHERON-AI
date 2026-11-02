import { NextResponse } from "next/server";
import { BillingError, createPortalSession } from "@/lib/server/billing";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/checkout/portal — portal da Stripe para trocar cartão, mudar de plano ou cancelar. */
export async function POST(req: Request) {
  const auth = await resolveAuth();
  if (!auth || auth.mode !== "authenticated") return NextResponse.json({ success: false, error: "Faça login para continuar." }, { status: 401 });
  const origin = new URL(req.url).origin;
  if (req.headers.get("origin") && req.headers.get("origin") !== origin) {
    return NextResponse.json({ success: false, error: "Origem inválida." }, { status: 403 });
  }
  try {
    const url = await createPortalSession(auth.user.id, origin);
    return NextResponse.json({ success: true, data: { url } });
  } catch (err) {
    if (err instanceof BillingError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error("[api/checkout/portal]", err);
    return NextResponse.json({ success: false, error: "Não foi possível abrir o portal de assinatura." }, { status: 502 });
  }
}
