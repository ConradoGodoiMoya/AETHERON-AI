import "server-only";
import type OpenAI from "openai";
import { normalizeModel, type EngineId } from "@/lib/agent/defaults";
import { serverEnv } from "./env";

/**
 * Engine routing. The client only knows the public engine names (Aetheron Swift / Core);
 * the concrete model behind each tier is resolved here, server-side, and never sent out.
 *   realtime → short conversational turns, latency first
 *   standard → everyday tasks (the agent's configured engine)
 *   deep     → code, debugging, multi-step reasoning
 */

export type RouteTier = "realtime" | "standard" | "deep";

export interface ModelRoute {
  tier: RouteTier;
  /** Concrete model id — server-only, never serialized to the browser. */
  model: string;
  /** Public engine name shown in the UI. */
  engine: string;
  reason: string;
}

const ENGINE_LABEL: Record<EngineId, string> = {
  "aetheron-core": "Aetheron Core",
  "aetheron-swift": "Aetheron Swift",
};

/** Resolves a public engine id to the model that powers it. */
export function resolveEngineModel(engine: string): string {
  return normalizeModel(engine) === "aetheron-swift" ? serverEnv.models.realtime : serverEnv.models.standard;
}

const CODE_SIGNALS =
  /```|\b(c[óo]digo|code|fun[çc][ãa]o|function|class|bug|erro|error|stack ?trace|exception|refator|refactor|implement|typescript|javascript|python|sql|regex|api|endpoint|compil|debug|script)\b/i;
const REASONING_SIGNALS =
  /\b(analis|compar|estrat[ée]g|planej|arquitet|prove|demonstr|passo a passo|step by step|otimiz|trade-?off|por que|why|calcul|deduz|avali)/i;
const SMALL_TALK = /^(oi|ol[áa]|bom dia|boa tarde|boa noite|obrigad|valeu|ok|beleza|tudo bem|hi|hello|thanks)\b/i;

export function routeTask(input: {
  text: string;
  /** The agent's own engine choice, used as the standard tier. */
  configuredEngine: string;
  mode: "auto" | "fixed";
  enabledTools: number;
}): ModelRoute {
  const { text, configuredEngine, mode, enabledTools } = input;
  const configured = normalizeModel(configuredEngine);
  const standard = { tier: "standard" as const, model: resolveEngineModel(configured), engine: ENGINE_LABEL[configured] };
  if (mode === "fixed") return { ...standard, reason: "engine fixa do agente" };

  const trimmed = text.trim();
  const deep = { tier: "deep" as const, model: serverEnv.models.deep, engine: "Aetheron Core · Deep" };
  if (CODE_SIGNALS.test(trimmed)) return { ...deep, reason: "tarefa de código detectada" };
  if (REASONING_SIGNALS.test(trimmed) || trimmed.length > 600) return { ...deep, reason: "raciocínio em múltiplas etapas" };
  // Very short turns stay on the realtime tier unless the agent has tools it may need to chain.
  if (SMALL_TALK.test(trimmed) || (trimmed.length < 120 && enabledTools === 0)) {
    return { tier: "realtime", model: serverEnv.models.realtime, engine: "Aetheron Swift", reason: "interação curta em tempo real" };
  }
  return { ...standard, reason: "tarefa geral" };
}

/** Converts a JSON-Schema tool definition into a function tool. */
export function functionTool(name: string, description: string, parameters: Record<string, unknown>): OpenAI.Chat.Completions.ChatCompletionTool {
  return { type: "function", function: { name, description, parameters } };
}

/** Upper bound of completion units per turn for the configured models. */
export const MAX_COMPLETION_TOKENS = 16_384;
