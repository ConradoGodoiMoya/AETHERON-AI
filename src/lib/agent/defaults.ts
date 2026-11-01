import type { AgentConfig, ToolDef } from "./types";

/**
 * Public engine ids. The browser only ever sees these brand names; the server maps them to
 * the underlying models (see lib/server/model-router.ts).
 */
export const MODEL_OPTIONS = [
  { id: "aetheron-core", label: "Aetheron Core · avançado" },
  { id: "aetheron-swift", label: "Aetheron Swift · rápido" },
] as const;

export type EngineId = (typeof MODEL_OPTIONS)[number]["id"];

export const DEFAULT_MODEL: EngineId = "aetheron-core";

/** Maps any stored value (including ids saved by older versions) to a public engine id. */
export function normalizeModel(model: string): EngineId {
  const known = MODEL_OPTIONS.find((m) => m.id === model);
  if (known) return known.id;
  return /mini|swift/i.test(model) ? "aetheron-swift" : DEFAULT_MODEL;
}

export const DEFAULT_TOOLS: ToolDef[] = [
  {
    id: "knowledge_search",
    name: "Busca na Base RAG",
    description: "Busca semântica (pgvector) nos documentos enviados.",
    enabled: true,
  },
  {
    id: "calculator",
    name: "Calculadora",
    description: "Avalia expressões aritméticas com precisão.",
    enabled: true,
  },
  {
    id: "current_time",
    name: "Relógio do Sistema",
    description: "Retorna data e hora atuais (UTC e local).",
    enabled: false,
  },
  {
    id: "http_fetch",
    name: "HTTP Fetch (allowlist)",
    description: "Lê páginas públicas de domínios autorizados.",
    enabled: false,
  },
];

export function createDefaultAgent(): AgentConfig {
  return {
    agentId: crypto.randomUUID(),
    identity: {
      name: "Nova-01",
      description: "Agente de operações de uso geral.",
      role: "Analista de Operações Autônomas",
      tone: "Preciso, técnico e cordial",
      provider: "aetheron",
      model: DEFAULT_MODEL,
      temperature: 0.7,
      topP: 1,
      routing: "auto",
    },
    instructions:
      "Você é um agente autônomo da Aetheron. Responda com clareza, explique o raciocínio quando útil e use as ferramentas disponíveis antes de supor fatos.",
    isPublic: false,
    memory: { mode: "buffer", windowSize: 12 },
    knowledge: [],
    tools: DEFAULT_TOOLS,
    safety: {
      blockPII: true,
      requireCitations: false,
      forbiddenTopics: [],
      maxOutputTokens: 16000,
    },
  };
}
