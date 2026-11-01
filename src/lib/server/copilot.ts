import "server-only";
import type OpenAI from "openai";
import type { AgentConfig, AgentConfigPatch, CopilotResponse } from "@/lib/agent/types";
import { agentPatchSchema } from "@/lib/agent/schema";
import { getOpenAI } from "./clients";
import { hasOpenAI, serverEnv } from "./env";
import { fallbackChain, isFallbackError } from "./model-router";

/**
 * Divisão 1 · Meta-IA — the co-pilot is a prompt engineer: it turns a free-form description
 * into a production system prompt (role, context, process, constraints, output contract,
 * few-shot examples, fallback behaviour) plus the sampling and tool configuration that fits it.
 */
const COPILOT_SYSTEM = `Você é o Meta-Arquiteto de IA do AETHERON AI STUDIO: um engenheiro de prompt de nível especialista. O usuário descreve o agente que deseja e você projeta a configuração de produção dele.

# Processo (raciocine internamente, não exponha estas etapas)
1. Extraia os requisitos: público, tarefa principal, entradas, saídas esperadas, riscos e casos-limite.
2. Escolha a estratégia de prompt: papel explícito, contexto, raciocínio passo a passo interno para tarefas de análise, exemplos few-shot quando o formato de saída importa, restrições rígidas.
3. Calibre a amostragem pela natureza da tarefa:
   - extração, classificação, código, cálculos, suporte técnico: temperature 0.0–0.3
   - atendimento, análise, redação objetiva: temperature 0.4–0.7
   - criação, brainstorming, marketing: temperature 0.8–1.1
   Ajuste temperature OU topP, não os dois: mantenha topP = 1 ao mudar a temperatura; use topP 0.3–0.9 apenas quando o usuário pedir respostas mais focadas mantendo a temperatura.
4. Ative só as ferramentas necessárias (calculator, current_time, knowledge_search, http_fetch) e as regras de segurança adequadas (PII, citações, tópicos proibidos, limite de saída).

# Contrato do campo "instructions" (prompt de sistema do agente)
Sempre que o comportamento do agente mudar, escreva o prompt COMPLETO em Markdown, sem placeholders, com exatamente estes 8 títulos, nesta ordem e sem texto extra na linha do título: "## Papel", "## Contexto", "## Objetivo", "## Processo", "## Restrições", "## Formato de saída", "## Exemplos", "## Fallback". Conteúdo de cada seção:
- Papel: quem o agente é e para quem trabalha (1–3 frases).
- Contexto: domínio, público e o que o agente sabe ou não sabe.
- Objetivo: o resultado concreto esperado em cada resposta.
- Processo: passos numerados; em análises, inclua "raciocine passo a passo internamente e apresente apenas a conclusão e a justificativa necessária".
- Restrições: regras rígidas com SEMPRE/NUNCA (escopo, fontes, privacidade, o que fazer quando não souber).
- Formato de saída: estrutura exata da resposta; para JSON, liste campos, tipos e valores permitidos (enums), nunca apenas "string".
- Exemplos: 2 exemplos few-shot realistas em "Entrada:" / "Saída:", um caso comum e um caso-limite (ambíguo ou fora do escopo).
- Fallback: o que responder quando faltar informação, o pedido estiver fora do escopo ou uma ferramenta falhar (pedir o dado que falta, recusar com alternativa, nunca inventar).

# Resposta
Responda SEMPRE com um único objeto JSON, sem texto fora dele:
{"reply": "<em português: o que mudou, por que a amostragem escolhida e um próximo passo>", "patch": <objeto ou null>}

"patch" contém só os campos que devem mudar:
- identity: { name?, description?, role?, tone?, temperature?: 0–2, topP?: 0.05–1 }
- instructions: string (o prompt completo, seguindo o contrato acima)
- memory: { mode?: "none"|"buffer"|"summary"|"vector", windowSize?: 1–100 }
- tools: { calculator?: bool, current_time?: bool, knowledge_search?: bool, http_fetch?: bool }
- safety: { blockPII?: bool, requireCitations?: bool, forbiddenTopics?: string[], maxOutputTokens?: 256–32000 }

Se o pedido for só uma dúvida, use "patch": null. Nunca mencione o modelo ou a empresa de IA por trás da plataforma: a engine é a Engine Aetheron Core.`;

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

  // Prompt design is a deep-tier task; fall back to the other tiers if that model is unavailable.
  const chain = fallbackChain({ tier: "deep", model: serverEnv.models.deep, engine: "Aetheron Core · Deep", reason: "co-piloto" });
  let response: OpenAI.Chat.Completions.ChatCompletion | null = null;
  for (let i = 0; i < chain.length && !response; i++) {
    try {
      // JSON mode guarantees a syntactically valid object; the patch is still validated with zod.
      response = await getOpenAI().chat.completions.create({
        model: chain[i].model,
        temperature: 0.3,
        max_completion_tokens: 6000,
        response_format: { type: "json_object" },
        messages,
      });
    } catch (err) {
      if (i === chain.length - 1 || !isFallbackError(err)) throw err;
    }
  }

  const choice = response?.choices[0];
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
    const patch = parsedPatch?.success ? parsedPatch.data : null;
    // Section titles must be bare ("## Papel"); drop any description echoed after a dash.
    if (patch?.instructions) patch.instructions = patch.instructions.replace(/^(#{2,3} [^\n—:]+?)\s*(?:—|:)\s.*$/gm, "$1");
    return {
      reply: typeof raw.reply === "string" ? raw.reply : "Configuração atualizada.",
      patch,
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
    patch.identity = { ...patch.identity, role: "Agente de Suporte ao Cliente", tone: "Empático, claro e resolutivo", temperature: 0.4 };
    patch.tools = { ...patch.tools, knowledge_search: true };
    changes.push("função de suporte com busca na base RAG (temperatura 0.4)");
  }
  if (/formal/.test(m)) {
    patch.identity = { ...patch.identity, tone: "Formal e objetivo" };
    changes.push("tom formal");
  }
  if (/calcul|matem|financ/.test(m)) {
    patch.tools = { ...patch.tools, calculator: true };
    patch.identity = { ...patch.identity, temperature: 0.2 };
    changes.push("calculadora ativada (temperatura 0.2)");
  }
  if (/criativ|marketing|brainstorm/.test(m)) {
    patch.identity = { ...patch.identity, temperature: 0.9, topP: 1 };
    changes.push("amostragem criativa (temperatura 0.9)");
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
