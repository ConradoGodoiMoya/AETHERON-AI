import "server-only";
import type OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { ToolId } from "@/lib/agent/types";
import { functionTool } from "./model-router";
import { embeddingsAvailable, searchKnowledge } from "./rag";

const HTTP_FETCH_ALLOWLIST = ["en.wikipedia.org", "pt.wikipedia.org", "developer.mozilla.org"];

export interface ToolContext {
  agentId: string;
  /** RLS-bound client of the caller; absent in local mode. */
  db?: SupabaseClient;
}

// Model-produced arguments are untrusted JSON, so every input is re-checked here before running.
const TOOL_INPUTS = {
  calculator: z.object({ expression: z.string().min(1).max(200) }),
  current_time: z.object({}).passthrough(),
  knowledge_search: z.object({ query: z.string().min(1).max(1000) }),
  http_fetch: z.object({ url: z.string().url().max(2048) }),
} satisfies Record<ToolId, z.ZodTypeAny>;

export const TOOL_SCHEMAS: Record<ToolId, OpenAI.Chat.Completions.ChatCompletionTool> = {
  calculator: functionTool("calculator", "Avalia uma expressão aritmética (+ - * / % ^ e parênteses) e retorna o resultado numérico.", {
    type: "object",
    properties: { expression: { type: "string", description: "Ex.: (12.5 * 4) / 3" } },
    required: ["expression"],
  }),
  current_time: functionTool("current_time", "Retorna a data e hora atuais em UTC e no fuso America/Sao_Paulo.", {
    type: "object",
    properties: {},
  }),
  knowledge_search: functionTool(
    "knowledge_search",
    "Busca semântica nos documentos da base de conhecimento do agente. Use antes de afirmar fatos sobre esses documentos.",
    {
      type: "object",
      properties: { query: { type: "string", description: "Pergunta ou termos de busca." } },
      required: ["query"],
    },
  ),
  http_fetch: functionTool("http_fetch", `Lê o texto de uma página pública. Somente domínios: ${HTTP_FETCH_ALLOWLIST.join(", ")}.`, {
    type: "object",
    properties: { url: { type: "string", description: "URL https completa." } },
    required: ["url"],
  }),
};

function evaluateArithmetic(expression: string): number {
  // Strict whitelist: digits, operators, dots, parentheses and spaces only — no identifiers can reach the evaluator.
  if (!/^[\d+\-*/%^().\s]{1,200}$/.test(expression)) {
    throw new Error("Expressão contém caracteres não permitidos.");
  }
  const result = Function(`"use strict"; return (${expression.replace(/\^/g, "**")});`)() as unknown;
  if (typeof result !== "number" || !Number.isFinite(result)) throw new Error("Resultado inválido.");
  return result;
}

export async function executeTool(id: string, rawInput: unknown, ctx: ToolContext): Promise<string> {
  if (!(id in TOOL_INPUTS)) throw new Error(`Ferramenta desconhecida: ${id}`);
  const parsed = TOOL_INPUTS[id as ToolId].safeParse(rawInput ?? {});
  if (!parsed.success) throw new Error(`Entrada inválida para ${id}: ${parsed.error.issues[0]?.message ?? "formato"}`);
  const input = parsed.data as Record<string, string>;

  switch (id as ToolId) {
    case "calculator":
      return String(evaluateArithmetic(input.expression));

    case "current_time": {
      const now = new Date();
      return JSON.stringify({
        utc: now.toISOString(),
        sao_paulo: now.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
      });
    }

    case "knowledge_search": {
      if (!ctx.db || !embeddingsAvailable()) {
        return "Base vetorial indisponível neste ambiente.";
      }
      const hits = await searchKnowledge(ctx.db, ctx.agentId, input.query);
      if (hits.length === 0) return "Nenhum trecho relevante encontrado.";
      return hits
        .map((h, i) => `[${i + 1}] (${h.file_name}, sim=${h.similarity.toFixed(2)})\n${h.content}`)
        .join("\n\n");
    }

    case "http_fetch": {
      const url = new URL(input.url);
      if (url.protocol !== "https:" || !HTTP_FETCH_ALLOWLIST.includes(url.hostname)) {
        throw new Error(`Domínio não autorizado: ${url.hostname}`);
      }
      const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "error" });
      const html = await res.text();
      return html
        .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .slice(0, 6000);
    }
  }
}
