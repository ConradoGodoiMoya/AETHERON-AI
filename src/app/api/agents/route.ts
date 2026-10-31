import { NextResponse } from "next/server";
import { agentConfigSchema } from "@/lib/agent/schema";
import { listAgents, saveAgentConfig } from "@/lib/server/agentRepo";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/agents — the caller's agents. */
export async function GET() {
  const auth = await resolveAuth();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (auth.mode === "local") return NextResponse.json({ mode: "local", agents: [] });

  try {
    return NextResponse.json({ mode: "authenticated", email: auth.user.email, agents: await listAgents(auth.supabase, auth.user.id) });
  } catch (err) {
    console.error("[api/agents]", err);
    return NextResponse.json({ error: "Falha ao listar agentes." }, { status: 500 });
  }
}

/** PUT /api/agents — create or update an agent from the studio config. */
export async function PUT(req: Request) {
  const auth = await resolveAuth();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (auth.mode === "local") {
    return NextResponse.json({ error: "Configure o Supabase para salvar agentes." }, { status: 409 });
  }

  const parsed = agentConfigSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Configuração inválida", issues: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await saveAgentConfig(auth.supabase, auth.user.id, parsed.data);
    return NextResponse.json({ ok: true, agentId: parsed.data.agentId });
  } catch (err) {
    console.error("[api/agents] save", err);
    return NextResponse.json({ error: "Falha ao salvar o agente." }, { status: 500 });
  }
}
