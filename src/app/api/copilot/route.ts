import { NextResponse } from "next/server";
import { copilotRequestSchema } from "@/lib/agent/schema";
import { runCopilot } from "@/lib/server/copilot";
import { friendlyLlmError } from "@/lib/server/llm-errors";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!(await resolveAuth())) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = copilotRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload inválido", issues: parsed.error.flatten() }, { status: 400 });
  }

  try {
    return NextResponse.json(await runCopilot(parsed.data.config, parsed.data.messages));
  } catch (err) {
    console.error("[api/copilot]", err);
    return NextResponse.json({ error: `Falha no co-piloto: ${friendlyLlmError(err)}` }, { status: 502 });
  }
}
