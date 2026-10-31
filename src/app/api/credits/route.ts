import { NextResponse } from "next/server";
import { getCredits } from "@/lib/server/credits";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/credits — the caller's plan and credit balance. */
export async function GET() {
  const auth = await resolveAuth();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  try {
    return NextResponse.json(await getCredits(auth));
  } catch (err) {
    console.error("[api/credits]", err);
    return NextResponse.json({ error: "Não foi possível carregar seus créditos." }, { status: 500 });
  }
}
