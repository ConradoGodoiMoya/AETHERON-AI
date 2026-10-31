import { NextResponse } from "next/server";
import { z } from "zod";
import { loadAgentConfig } from "@/lib/server/agentRepo";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/agents/:id — full config of an agent visible to the caller. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const auth = await resolveAuth();
  if (!auth || auth.mode === "local") return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (!z.string().uuid().safeParse(params.id).success) {
    return NextResponse.json({ error: "id inválido" }, { status: 400 });
  }

  const config = await loadAgentConfig(auth.supabase, params.id).catch(() => null);
  if (!config) return NextResponse.json({ error: "Agente não encontrado." }, { status: 404 });
  return NextResponse.json(config);
}
