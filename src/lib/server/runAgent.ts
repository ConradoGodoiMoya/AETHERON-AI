import "server-only";
import type OpenAI from "openai";
import type { Stream } from "openai/streaming";
import type { AgentConfig, AgentStreamEvent, TraceEntry } from "@/lib/agent/types";
import { buildSystemPrompt } from "@/lib/agent/prompt";
import { getOpenAI } from "./clients";
import { hasOpenAI } from "./env";
import { fallbackChain, isFallbackError, MAX_COMPLETION_TOKENS, routeTask } from "./model-router";
import { executeTool, TOOL_SCHEMAS, type ToolContext } from "./tools";

type Turn = { role: "user" | "assistant"; content: string };
type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export interface RunContext extends ToolContext {
  signal?: AbortSignal;
}

/** Final result collected while streaming, for persistence. */
export interface RunOutcome {
  reply: string;
  thoughtProcess: (TraceEntry & { ts: number })[];
  usage?: { inputTokens: number; outputTokens: number };
}

const MAX_TOOL_ROUNDS = 6;

/**
 * Streams one agent turn as AgentStreamEvents. `outcome` is filled in as the
 * stream progresses so the caller can persist it once the generator finishes.
 */
export async function* streamAgent(
  config: AgentConfig,
  history: Turn[],
  ctx: RunContext,
  outcome: RunOutcome,
): AsyncGenerator<AgentStreamEvent> {
  const windowed = config.memory.mode === "none" ? history.slice(-1) : history.slice(-config.memory.windowSize);
  const source = hasOpenAI() ? streamEngine(config, windowed, ctx) : streamMock(config, windowed, ctx);

  let thought: (TraceEntry & { ts: number }) | null = null;
  for await (const event of source) {
    // Mirror the stream into the persisted reasoning tree.
    if (event.type === "thought_start") {
      thought = { kind: "thought", title: "Raciocínio", detail: "", ts: Date.now() };
      outcome.thoughtProcess.push(thought);
    } else if (event.type === "thought_delta" && thought) {
      thought.detail += event.text;
    } else if (event.type === "trace") {
      outcome.thoughtProcess.push({ ...event.entry, ts: Date.now() });
    } else if (event.type === "usage") {
      // Consumption metrics stay server-side (persistence/billing) and are never streamed out.
      outcome.usage = { inputTokens: event.inputTokens, outputTokens: event.outputTokens };
      continue;
    } else if (event.type === "done") {
      outcome.reply = event.reply;
    }
    yield event;
  }
}

/** Accumulates streamed tool-call fragments (Chat Completions sends them by index). */
interface PendingCall {
  id: string;
  name: string;
  args: string;
}

/** Events produced by the engine loop: the public stream plus server-only usage metrics. */
type EngineEvent = AgentStreamEvent | { type: "usage"; inputTokens: number; outputTokens: number };

async function* streamEngine(config: AgentConfig, history: Turn[], ctx: RunContext): AsyncGenerator<EngineEvent> {
  const client = getOpenAI();
  const tools = config.tools.filter((t) => t.enabled).map((t) => TOOL_SCHEMAS[t.id]);
  const messages: ChatMessage[] = [{ role: "system", content: buildSystemPrompt(config) }, ...history];
  let inputTokens = 0;
  let outputTokens = 0;
  let reply = "";

  // Route this turn to a model tier based on what the user just asked.
  const lastUser = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
  const route = routeTask({ text: lastUser, configuredEngine: config.identity.model, mode: config.identity.routing, enabledTools: tools.length });
  yield { type: "route", tier: route.tier, engine: route.engine, reason: route.reason };
  yield {
    type: "trace",
    entry: {
      kind: "system",
      title: `Processando via Engine ${route.engine}`,
      detail: `${route.reason} · temperatura ${config.identity.temperature} · top-p ${config.identity.topP ?? 1} · ${tools.length} ferramenta(s)`,
    },
  };

  // Fallback strategy: if the routed engine is unavailable before the response starts, the turn
  // moves down the chain (deep → standard → realtime) and stays there for the remaining rounds.
  const chain = fallbackChain(route);
  let engineIndex = 0;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    yield { type: "status", status: "thinking" };

    let stream: Stream<OpenAI.Chat.Completions.ChatCompletionChunk>;
    for (;;) {
      try {
        stream = await client.chat.completions.create(
          {
            model: chain[engineIndex].model,
            temperature: config.identity.temperature,
            top_p: config.identity.topP ?? 1,
            max_completion_tokens: Math.min(config.safety.maxOutputTokens, MAX_COMPLETION_TOKENS),
            messages,
            ...(tools.length > 0 ? { tools, tool_choice: "auto" as const } : {}),
            stream: true,
            stream_options: { include_usage: true },
          },
          { signal: ctx.signal },
        );
        break;
      } catch (err) {
        if (engineIndex >= chain.length - 1 || !isFallbackError(err)) throw err;
        engineIndex++;
        yield { type: "trace", entry: { kind: "system", title: `Fallback para Engine ${chain[engineIndex].engine}`, detail: "engine anterior indisponível" } };
      }
    }

    const calls = new Map<number, PendingCall>();
    let roundText = "";
    let finishReason: string | null = null;
    let phase: "responding" | "coding" = "responding";

    for await (const chunk of stream) {
      if (chunk.usage) {
        inputTokens += chunk.usage.prompt_tokens;
        outputTokens += chunk.usage.completion_tokens;
      }
      const choice = chunk.choices[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;

      const text = choice.delta.content;
      if (text) {
        if (!roundText) {
          yield { type: "status", status: "responding" };
          if (reply) {
            reply += "\n\n";
            yield { type: "text_delta", text: "\n\n" };
          }
        }
        roundText += text;
        reply += text;
        yield { type: "text_delta", text };
        // Inside an open ``` fence the agent is writing code: switch the core to CODING.
        const next = (reply.match(/```/g)?.length ?? 0) % 2 === 1 ? "coding" : "responding";
        if (next !== phase) {
          phase = next;
          yield { type: "status", status: phase };
        }
      }

      for (const delta of choice.delta.tool_calls ?? []) {
        let call = calls.get(delta.index);
        if (!call) {
          call = { id: delta.id ?? `call_${delta.index}`, name: "", args: "" };
          calls.set(delta.index, call);
          yield { type: "status", status: "tool" };
        }
        if (delta.id) call.id = delta.id;
        if (delta.function?.name) call.name += delta.function.name;
        if (delta.function?.arguments) call.args += delta.function.arguments;
      }
    }

    if (finishReason === "content_filter") {
      yield { type: "trace", entry: { kind: "error", title: "Resposta bloqueada pelo filtro de conteúdo" } };
      yield { type: "usage", inputTokens, outputTokens };
      yield { type: "done", reply: reply || "Não posso ajudar com essa solicitação." };
      return;
    }
    // A truncated turn may carry incomplete tool arguments — never execute them.
    if (finishReason === "length") {
      yield { type: "trace", entry: { kind: "error", title: "Resposta truncada (limite de tamanho da resposta)" } };
      yield { type: "usage", inputTokens, outputTokens };
      yield { type: "done", reply };
      return;
    }
    if (calls.size === 0) {
      yield { type: "trace", entry: { kind: "response", title: "Resposta final" } };
      yield { type: "usage", inputTokens, outputTokens };
      yield { type: "done", reply };
      return;
    }

    const ordered = [...calls.entries()].sort(([a], [b]) => a - b).map(([, c]) => c);
    messages.push({
      role: "assistant",
      content: roundText || null,
      tool_calls: ordered.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.args || "{}" } })),
    });

    yield { type: "status", status: "tool" };
    for (const call of ordered) {
      let output: string;
      try {
        const input: unknown = JSON.parse(call.args || "{}");
        output = await executeTool(call.name, input, ctx);
        yield { type: "trace", entry: { kind: "tool", title: `${call.name}(${call.args || "{}"})`, detail: output.length > 800 ? `${output.slice(0, 800)}…` : output } };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        output = `ERRO: ${message}`;
        yield { type: "trace", entry: { kind: "error", title: `${call.name} falhou`, detail: message } };
      }
      // Every tool call must get its own tool message, in order.
      messages.push({ role: "tool", tool_call_id: call.id, content: output });
    }
  }

  yield { type: "trace", entry: { kind: "error", title: `Limite de ${MAX_TOOL_ROUNDS} rodadas de ferramentas atingido` } };
  yield { type: "usage", inputTokens, outputTokens };
      yield { type: "done", reply: reply || "Atingi o limite de etapas para esta tarefa." };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Deterministic offline simulation so the studio is usable before keys are configured. */
async function* streamMock(config: AgentConfig, history: Turn[], ctx: RunContext): AsyncGenerator<AgentStreamEvent> {
  const last = history[history.length - 1]?.content ?? "";
  yield { type: "trace", entry: { kind: "system", title: "Modo demonstração", detail: "Engine Aetheron Core em modo demonstração — resposta gerada localmente." } };
  yield { type: "status", status: "thinking" };
  yield { type: "thought_start" };
  for (const word of `Analisando a solicitação: "${last.slice(0, 120)}". Verificando ferramentas e regras de segurança.`.split(" ")) {
    yield { type: "thought_delta", text: `${word} ` };
    await sleep(25);
  }

  let toolNote = "";
  const math = last.match(/[\d.(][\d.()+\-*/^\s]*[-+*/^][\d.()+\-*/^\s]*[\d)]/);
  if (math && config.tools.some((t) => t.id === "calculator" && t.enabled)) {
    yield { type: "status", status: "tool" };
    try {
      const expression = math[0].trim();
      const value = await executeTool("calculator", { expression }, ctx);
      yield { type: "trace", entry: { kind: "tool", title: `calculator(${JSON.stringify({ expression })})`, detail: value } };
      toolNote = ` O resultado do cálculo é ${value}.`;
    } catch {
      /* ignore in simulation */
    }
    await sleep(300);
  }

  yield { type: "status", status: "responding" };
  const reply = `[${config.identity.name} · demonstração] Recebi: "${last.slice(0, 200)}".${toolNote} A Engine Aetheron Core completa está desativada neste ambiente.`;
  for (const word of reply.split(/(?<= )/)) {
    yield { type: "text_delta", text: word };
    await sleep(30);
  }
  yield { type: "trace", entry: { kind: "response", title: "Resposta final" } };
  yield { type: "done", reply, mock: true };
}
