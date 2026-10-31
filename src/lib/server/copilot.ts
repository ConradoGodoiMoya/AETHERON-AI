import "server-only";
import type OpenAI from "openai";
import type { AgentConfig, AgentConfigPatch, CopilotResponse } from "@/lib/agent/types";
import { agentPatchSchema } from "@/lib/agent/schema";
import { getOpenAI } from "./clients";
import { hasOpenAI } from "./env";

const COPILOT_MODEL = "gpt-4o";

const COPILOT_SYSTEM = `Você é o Co-piloto de Engenharia do AETHERON AI STUDIO. O usuário descreve o agente que deseja e você ajusta a configuração dele.

Responda SEMPRE com um único objeto JSON, sem texto fora dele, no formato:
{"reply": "<explicação curta, em português, do que mudou e uma sugestão de próximo passo>", "patch": <objeto ou null>}

"patch" contém só os campos que devem mudar:
- identity: { name?, role?, tone? }
- instructions: string (prompt de sistema completo e bem estruturado, quando o comportamento mudar)
- memory: { mode?: "none"|"buffer"|"summary"|"vector", windowSize?: 1-100 }
- tools: { calculator?: bool, current_time?: bool, knowledge_search?: bool, http_fetch?: bool }
- safety: { blockPII?: bool, requireCitations?: bool, forbiddenTopics?: string[], maxOutputTokens?: 256-32000 }

Se o pedido for só uma dúvida, use "patch": null.`;

export async function runCopilot(
  config: AgentConfig,
  history: { role: "user" | "assistant"; content: string }[],
): Promise<CopilotResponse> {
  if (!hasOpenAI()) return heuristicCopilot(history[history.length - 1]?.content ?? "");

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: COPILOT_SYSTEM },
    {
      role: "system",
      content: `Configuração atual do agente (JSON):\n${JSON.stringify({ ...config, knowledge: config.knowledge.map((k) => k.name) })}`,
    },
    ...history.slice(-12).map((m) => ({ role: m.role, content: m.content })),
  ];
  // JSON mode guarantees a syntactically valid object; the patch is still validated with zod.
  const response = await getOpenAI().chat.completions.create({
    model: COPILOT_MODEL,
    temperature: 0.3,
    max_completion_tokens: 4000,
    response_format: { type: "json_object" },
    messages,
  });

  const choice = response.choices[0];
  if (!choice || choice.finish_reason === "content_filter") {
    return { reply: "Não posso aplicar essa configuração.", patch: null };
  }
  return parseCopilotJson(choice.message.content ?? "");
}

function parseCopilotJson(text: string): CopilotResponse {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return { reply: text.trim() || "Sem resposta.", patch: null };
  try {
    const raw = JSON.parse(text.slice(start, end + 1)) as { reply?: unknown; patch?: unknown };
    const parsedPatch = raw.patch ? agentPatchSchema.safeParse(raw.patch) : null;
    return {
      reply: typeof raw.reply === "string" ? raw.reply : "Configuração atualizada.",
      patch: parsedPatch?.success ? parsedPatch.data : null,
    };
  } catch {
    return { reply: text.trim(), patch: null };
  }
}

/** Keyword-based fallback so the co-pilot works offline (no API key). */
function heuristicCopilot(message: string): CopilotResponse {
  const m = message.toLowerCase();
  const patch: AgentConfigPatch = {};
  const changes: string[] = [];

  const name = message.match(/(?:nome|chame?-?se|chamado)\s+(?:de\s+|é\s+)?["“]?([\p{L}\d\-_ ]{2,30})["”]?/iu);
  if (name) {
    patch.identity = { ...patch.identity, name: name[1].trim() };
    changes.push(`nome → ${name[1].trim()}`);
  }
  if (/suporte|atendimento|cliente/.test(m)) {
    patch.identity = { ...patch.identity, role: "Agente de Suporte ao Cliente", tone: "Empático, claro e resolutivo" };
    patch.tools = { ...patch.tools, knowledge_search: true };
    changes.push("função de suporte com busca na base RAG");
  }
  if (/formal/.test(m)) {
    patch.identity = { ...patch.identity, tone: "Formal e objetivo" };
    changes.push("tom formal");
  }
  if (/calcul|matem|financ/.test(m)) {
    patch.tools = { ...patch.tools, calculator: true };
    changes.push("calculadora ativada");
  }
  if (/rel[óo]gio|hora|data|tempo real/.test(m)) {
    patch.tools = { ...patch.tools, current_time: true };
    changes.push("relógio do sistema ativado");
  }
  if (/cita[çc]|fonte/.test(m)) {
    patch.safety = { ...patch.safety, requireCitations: true };
    changes.push("citações obrigatórias");
  }
  if (/mem[óo]ria longa|lembrar/.test(m)) {
    patch.memory = { mode: "vector", windowSize: 30 };
    changes.push("memória vetorial");
  }

  const hasPatch = changes.length > 0;
  return {
    reply: hasPatch
      ? `[demonstração] Apliquei: ${changes.join(", ")}. O co-piloto completo da Engine Aetheron Core está desativado neste ambiente.`
      : "[demonstração] Descreva o agente (função, tom, ferramentas, regras) e eu ajusto a configuração. O co-piloto completo da Engine Aetheron Core está desativado neste ambiente.",
    patch: hasPatch ? patch : null,
    mock: true,
  };
}
