import { NextResponse } from "next/server";
import { agentRunRequestSchema } from "@/lib/agent/schema";
import type { AgentConfig, AgentStreamEvent } from "@/lib/agent/types";
import { ensureSession, insertMessage, loadAgentConfig, loadHistory } from "@/lib/server/agentRepo";
import { streamAgent, type RunOutcome } from "@/lib/server/runAgent";
import { sseResponse } from "@/lib/server/sse";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST /api/agent/run — Server-Sent Events.
 *
 * Authenticated: validates the Supabase session, loads the agent (RLS: own or public),
 * loads/creates the playground session, persists the user message, streams the run and
 * persists the reply with its `thought_process`.
 * Local mode (no Supabase, dev only): uses the `draft` config and `history` from the body.
 */
export async function POST(req: Request) {
  const auth = await resolveAuth();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const parsed = agentRunRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload inválido", issues: parsed.error.flatten() }, { status: 400 });
  }
  const body = parsed.data;

  let config: AgentConfig | null;
  let history: { role: "user" | "assistant"; content: string }[];
  let sessionId: string | null = null;
  let userMessageId: string | null = null;

  if (auth.mode === "authenticated") {
    const db = auth.supabase;
    try {
      config = await loadAgentConfig(db, body.agentId);
      if (!config) return NextResponse.json({ error: "Agente não encontrado." }, { status: 404 });
      sessionId = await ensureSession(db, body.agentId, body.sessionId, body.message);
      history = await loadHistory(db, sessionId, Math.max(config.memory.windowSize - 1, 1));
      userMessageId = await insertMessage(db, { session_id: sessionId, role: "user", content: body.message });
    } catch (err) {
      console.error("[api/agent/run] load", err);
      return NextResponse.json({ error: "Falha ao carregar o agente." }, { status: 500 });
    }
  } else {
    if (!body.draft || body.draft.agentId !== body.agentId) {
      return NextResponse.json({ error: "Modo local requer a configuração 'draft' do agente." }, { status: 400 });
    }
    config = body.draft;
    history = body.history ?? [];
  }
  history = [...history, { role: "user", content: body.message }];

  const outcome: RunOutcome = { reply: "", thoughtProcess: [] };
  const ctx = { agentId: config.agentId, db: auth.mode === "authenticated" ? auth.supabase : undefined, signal: req.signal };
  const agentConfig = config;

  async function* events(): AsyncGenerator<AgentStreamEvent> {
    yield { type: "session", sessionId };
    try {
      yield* streamAgent(agentConfig, history, ctx, outcome);
    } finally {
      // Persist whatever was produced, even if the client disconnected mid-stream.
      if (auth?.mode === "authenticated" && sessionId && (outcome.reply || outcome.thoughtProcess.length > 0)) {
        await insertMessage(auth.supabase, {
          session_id: sessionId,
          parent_id: userMessageId,
          role: "assistant",
          content: outcome.reply,
          thought_process: outcome.thoughtProcess,
          usage: outcome.usage ?? null,
        }).catch((err) => console.error("[api/agent/run] persist", err));
      }
    }
  }

  return sseResponse(events());
}
