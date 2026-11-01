import "server-only";
import type OpenAI from "openai";
import { z } from "zod";
import { auditProject, formatDiagnostics, isSoftwareProject, MAX_HEAL_ATTEMPTS, validateGeneratedFile } from "@/lib/os/builder";
import { CAD_SPEC_JSON_SCHEMA, cadFilesFromSpec, cadSpecSchema, estimateMassProperties, wantsHardware } from "@/lib/os/cad-generator";

import { languageFor, OS_LIMITS, osPathSchema } from "@/lib/os/files";
import { FIRMWARE_SPEC_JSON_SCHEMA, firmwareFilesFromSpec, firmwareSpecSchema } from "@/lib/os/firmware-generator";
import type { OsBlueprint, OsFile, OsStreamEvent } from "@/lib/os/types";
import { getOpenAI } from "../clients";
import { hasOpenAI } from "../env";
import { functionTool, MAX_COMPLETION_TOKENS } from "../model-router";
import { buildOsUserTurn, OS_SYSTEM_PROMPT } from "./prompt";
import { buildRoverCadSpec, buildRoverFirmwareSpec, buildTemplateProject } from "./template";

const OS_MODEL = "gpt-4o";
// gpt-4o writes at most ~16k tokens per turn, so large projects take more tool rounds.
const MAX_ROUNDS = 30;

const TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  functionTool("set_blueprint", "Define o blueprint do SaaS: nome, descrição, entidades com campos, telas e papéis de usuário.", {
    type: "object",
    properties: {
      name: { type: "string" },
      description: { type: "string" },
      entities: {
        type: "array",
        items: {
          type: "object",
          properties: { name: { type: "string" }, fields: { type: "array", items: { type: "string" } } },
          required: ["name", "fields"],
        },
      },
      screens: { type: "array", items: { type: "string" } },
      roles: { type: "array", items: { type: "string" } },
    },
    required: ["name", "description", "entities", "screens", "roles"],
  }),
  functionTool("write_file", "Cria ou substitui um arquivo do projeto com o conteúdo completo.", {
    type: "object",
    properties: {
      path: { type: "string", description: "Caminho relativo, ex.: app/api/members/route.ts" },
      content: { type: "string", description: "Conteúdo completo do arquivo." },
    },
    required: ["path", "content"],
  }),
  functionTool("delete_file", "Remove um arquivo do projeto.", {
    type: "object",
    properties: { path: { type: "string" } },
    required: ["path"],
  }),
  functionTool(
    "set_cad_spec",
    "Define a carcaça/estrutura física (robôs, dispositivos, gabinetes) como peças primitivas em mm. O servidor gera hardware/<nome>.cad.json, .scad e -top.dxf; o STL é exportado pelo visualizador 3D.",
    CAD_SPEC_JSON_SCHEMA,
  ),
  functionTool(
    "set_firmware_spec",
    "Define o firmware embarcado (ESP32): saídas, sensores (analog, digital, i2c, spi, uart), malhas PID, parada de emergência por hardware, Wi-Fi/MQTT redundantes. O servidor gera firmware/<nome>/ em C++17 sobre FreeRTOS (tarefas estáticas, fila de comandos, ISR, watchdog por tarefa, fail-safe) e ros2/<nome>_bridge/ (ponte ROS 2).",
    FIRMWARE_SPEC_JSON_SCHEMA,
  ),
];

// Model-produced arguments are untrusted JSON — validate before applying.
const blueprintInput = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(1000),
  entities: z.array(z.object({ name: z.string().max(80), fields: z.array(z.string().max(120)).max(60) })).max(40),
  screens: z.array(z.string().max(120)).max(40),
  roles: z.array(z.string().max(80)).max(20),
});
const writeInput = z.object({ path: osPathSchema, content: z.string().max(OS_LIMITS.maxFileBytes) });
const deleteInput = z.object({ path: osPathSchema });

export interface OsRunInput {
  prompt: string;
  files: OsFile[];
  errors: string[];
  history: { role: "user" | "assistant"; content: string }[];
  workspace: "saas" | "hardware";
  signal?: AbortSignal;
}

/** Collected while streaming, for persistence. */
export interface OsRunOutcome {
  summary: string;
  blueprint: OsBlueprint | null;
  written: Map<string, OsFile>;
  deleted: Set<string>;
  thoughts: string;
}

export async function* streamOsGeneration(input: OsRunInput, outcome: OsRunOutcome): AsyncGenerator<OsStreamEvent> {
  const source = hasOpenAI() ? streamOpenAIBuild(input) : streamTemplate(input);
  for await (const event of source) {
    if (event.type === "file") {
      outcome.written.set(event.file.path, event.file);
      outcome.deleted.delete(event.file.path);
    } else if (event.type === "file_delete") {
      outcome.deleted.add(event.path);
      outcome.written.delete(event.path);
    } else if (event.type === "blueprint") {
      outcome.blueprint = event.blueprint;
    } else if (event.type === "thought_delta") {
      outcome.thoughts += event.text;
    } else if (event.type === "done") {
      outcome.summary = event.summary;
    }
    yield event;
  }
}

/** Outcome of one tool call, sent back to the model as a `tool` message. */
interface ToolResult {
  toolCallId: string;
  content: string;
  isError?: boolean;
}

/** Validates and applies one tool call; returns the stream events it produces and its tool_result. */
function createToolProcessor(input: OsRunInput) {
  // Current project state (input snapshot + this run's writes), used for limits and the audit.
  const project = new Map(input.files.map((f) => [f.path, f.content]));
  const changed = new Set<string>();
  const healAttempts = new Map<string, number>();

  function writeFile(path: string, content: string): OsStreamEvent | string {
    if (!project.has(path) && project.size >= OS_LIMITS.maxFiles) return `Limite de ${OS_LIMITS.maxFiles} arquivos atingido.`;
    project.set(path, content);
    changed.add(path);
    return { type: "file", file: { path, language: languageFor(path), content } };
  }

  /**
   * Self-healing gate: a file with syntax errors is not shown in the preview; its diagnostics go
   * back to the model as a tool error so it rewrites the file. After MAX_HEAL_ATTEMPTS the last
   * version is accepted (flagged) so a stubborn file can't stall the whole build.
   */
  function writeValidated(path: string, content: string): { events: OsStreamEvent[]; error?: string } {
    const diagnostics = validateGeneratedFile(path, content);
    if (diagnostics.length === 0) {
      const event = writeFile(path, content);
      return typeof event === "string" ? { events: [], error: event } : { events: [event] };
    }
    const attempt = (healAttempts.get(path) ?? 0) + 1;
    healAttempts.set(path, attempt);
    const report = formatDiagnostics(path, diagnostics);
    if (attempt < MAX_HEAL_ATTEMPTS) {
      return {
        events: [{ type: "heal", path, attempt, diagnostics: report, accepted: false }],
        error: `O arquivo NÃO foi salvo: falhou na validação de sintaxe (tentativa ${attempt}/${MAX_HEAL_ATTEMPTS}).\n${report}\nCorrija a causa e reescreva o arquivo completo com write_file.`,
      };
    }
    const event = writeFile(path, content);
    return typeof event === "string"
      ? { events: [], error: event }
      : { events: [{ type: "heal", path, attempt, diagnostics: report, accepted: true }, event] };
  }

  function snapshot(): { path: string; content: string }[] {
    return [...project].map(([path, content]) => ({ path, content }));
  }

  function process(id: string, name: string, raw: unknown): { events: OsStreamEvent[]; result: ToolResult } {
    const ok = (content: string, events: OsStreamEvent[] = []) => ({ events, result: { toolCallId: id, content } });
    const fail = (content: string) => ({ events: [], result: { toolCallId: id, content: `ERRO: ${content}`, isError: true } });

    if (name === "set_blueprint") {
      const parsed = blueprintInput.safeParse(raw);
      if (!parsed.success) return fail(`Blueprint inválido: ${parsed.error.issues[0]?.message}`);
      return ok("Blueprint registrado.", [{ type: "blueprint", blueprint: parsed.data }]);
    }

    if (name === "write_file") {
      const parsed = writeInput.safeParse(raw);
      if (!parsed.success) return fail(`Entrada inválida: ${parsed.error.issues[0]?.message}`);
      const { events, error } = writeValidated(parsed.data.path, parsed.data.content);
      if (error) return { events, result: { toolCallId: id, content: `ERRO: ${error}`, isError: true } };
      const healed = events.some((e) => e.type === "heal") ? " (aceito com avisos de validação)" : "";
      return ok(`ok: ${parsed.data.path}${healed}`, events);
    }

    if (name === "delete_file") {
      const parsed = deleteInput.safeParse(raw);
      if (!parsed.success) return fail("Caminho inválido.");
      project.delete(parsed.data.path);
      changed.add(parsed.data.path);
      return ok(`removido: ${parsed.data.path}`, [{ type: "file_delete", path: parsed.data.path }]);
    }

    if (name === "set_cad_spec") {
      const parsed = cadSpecSchema.safeParse(raw);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return fail(`Especificação CAD inválida em ${issue?.path.join(".")}: ${issue?.message}`);
      }
      // Analytic estimate: mesh CSG is CPU-bound and would block the server; the 3D viewer computes the exact value.
      const mass = estimateMassProperties(parsed.data);
      const events: OsStreamEvent[] = [];
      for (const file of cadFilesFromSpec(parsed.data, mass)) {
        const event = writeFile(file.path, file.content);
        if (typeof event === "string") return fail(event);
        events.push(event);
      }
      const paths = events.flatMap((e) => (e.type === "file" ? [e.file.path] : []));
      return ok(
        `Carcaça gerada: ${paths.join(", ")}. Massa estimada ${mass.totalMassG.toFixed(0)} g, centro de massa [${mass.centerOfMass.map((c) => c.toFixed(1)).join(", ")}] mm. Esses arquivos são derivados da especificação — não os escreva com write_file; para alterar, chame set_cad_spec de novo.`,
        events,
      );
    }

    if (name === "set_firmware_spec") {
      const parsed = firmwareSpecSchema.safeParse(raw);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return fail(`Especificação de firmware inválida em ${issue?.path.join(".")}: ${issue?.message}`);
      }
      const events: OsStreamEvent[] = [];
      for (const file of firmwareFilesFromSpec(parsed.data)) {
        const event = writeFile(file.path, file.content);
        if (typeof event === "string") return fail(event);
        events.push(event);
      }
      const paths = events.flatMap((e) => (e.type === "file" ? [e.file.path] : []));
      return ok(`Firmware gerado: ${paths.join(", ")}. Derivado da especificação — para alterar, chame set_firmware_spec de novo.`, events);
    }

    return fail(`Ferramenta desconhecida: ${name}`);
  }

  return { process, changed, snapshot };
}

/** A tool call being streamed (Chat Completions sends name/arguments in fragments, keyed by index). */
interface PendingCall {
  id: string;
  name: string;
  args: string;
  announced: boolean;
  result?: ToolResult;
}

async function* streamOpenAIBuild(input: OsRunInput): AsyncGenerator<OsStreamEvent> {
  const client = getOpenAI();
  const hardwareHint =
    input.workspace === "hardware"
      ? "\n\n<modo>Divisão de Robótica: o entregável é o hardware. Chame set_cad_spec (estrutura, fixadores M3/M4, folgas, componentes com massa) e set_firmware_spec quando houver eletrônica. Gere software web apenas se o pedido solicitar explicitamente.</modo>"
      : wantsHardware(input.prompt)
        ? "\n\n<observacao>O pedido envolve hardware físico: além do software, chame set_cad_spec com a carcaça/estrutura.</observacao>"
        : "";
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: OS_SYSTEM_PROMPT },
    ...input.history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: buildOsUserTurn(input.prompt, input.files, input.errors) + hardwareHint },
  ];
  const tools = createToolProcessor(input);
  let summary = "";
  let auditRoundUsed = false;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    yield { type: "status", status: "thinking" };

    const stream = await client.chat.completions.create(
      {
        model: OS_MODEL,
        // Low temperature for code; targeted fixes of reported errors even lower.
        temperature: input.errors.length > 0 ? 0.1 : 0.2,
        max_completion_tokens: MAX_COMPLETION_TOKENS,
        messages,
        tools: TOOLS,
        tool_choice: "auto",
        parallel_tool_calls: true,
        stream: true,
      },
      { signal: input.signal },
    );

    const calls = new Map<number, PendingCall>();
    let roundText = "";
    let finishReason: string | null = null;

    /** Applies a finished call immediately so long or interrupted turns still deliver every completed file. */
    function* settle(call: PendingCall): Generator<OsStreamEvent> {
      if (call.result) return;
      let raw: unknown;
      try {
        raw = JSON.parse(call.args || "{}");
      } catch {
        return; // incomplete JSON — decided after the stream ends
      }
      const { events, result } = tools.process(call.id, call.name, raw);
      call.result = result;
      yield* events;
    }

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;

      const text = choice.delta.content;
      if (text) {
        if (!roundText) yield { type: "status", status: "responding" };
        roundText += text;
        summary += text;
        yield { type: "text_delta", text };
      }

      for (const delta of choice.delta.tool_calls ?? []) {
        let call = calls.get(delta.index);
        if (!call) {
          // A new index means every earlier call's arguments are complete.
          for (const [index, previous] of calls) if (index < delta.index) yield* settle(previous);
          call = { id: delta.id ?? `call_${delta.index}`, name: "", args: "", announced: false };
          calls.set(delta.index, call);
          yield { type: "status", status: "tool" };
        }
        if (delta.id) call.id = delta.id;
        if (delta.function?.name) call.name += delta.function.name;
        if (delta.function?.arguments) {
          const before = call.args.length;
          call.args += delta.function.arguments;
          // Server-side progress trace for long tool arguments (never sent to the browser).
          if (Math.floor(call.args.length / 8000) > Math.floor(before / 8000)) {
            console.info(`[os/generate] ${call.name}: ${call.args.length} chars · …${call.args.slice(-160).replace(/\s+/g, " ")}`);
          }
        }
        if (!call.announced && call.name === "write_file") {
          // Surface which file is being written as soon as its path has streamed in.
          const path = /"path"\s*:\s*"([^"]+)"/.exec(call.args.slice(0, 400))?.[1];
          if (path) {
            call.announced = true;
            yield { type: "file_start", path };
          }
        }
      }
    }

    if (finishReason === "content_filter") {
      yield { type: "error", message: "A solicitação foi bloqueada pela política de uso do Aetheron OS AI." };
      return;
    }

    const ordered = [...calls.entries()].sort(([a], [b]) => a - b).map(([, c]) => c);
    // Settle the last call(s); a truncated turn ("length") may leave incomplete arguments behind.
    for (const call of ordered) yield* settle(call);

    if (finishReason === "length") {
      if (ordered.some((c) => !c.result)) {
        yield { type: "error", message: "Geração truncada (limite de tamanho por etapa). Os arquivos concluídos foram mantidos — peça para continuar." };
        return;
      }
    }

    if (ordered.length === 0) {
      // Architecture gate: a software build must ship the full enterprise blueprint. One
      // completion round is requested for anything missing before the run is reported done.
      const files = tools.snapshot();
      if (isSoftwareProject(files.map((f) => f.path))) {
        const audit = auditProject(files);
        yield { type: "audit", items: audit };
        const missing = audit.filter((a) => !a.ok);
        if (missing.length > 0 && !auditRoundUsed && round < MAX_ROUNDS - 1) {
          auditRoundUsed = true;
          messages.push({ role: "assistant", content: roundText || "Concluído." });
          messages.push({
            role: "user",
            content: `<auditoria_arquitetura>\nO projeto ainda não atende ao blueprint obrigatório:\n${missing.map((m) => `- ${m.label}: ${m.hint}`).join("\n")}\n</auditoria_arquitetura>\nComplete os itens faltantes agora com write_file, mantendo a coerência com os arquivos existentes.`,
          });
          continue;
        }
      }
      yield { type: "done", summary: summary.trim(), changedPaths: [...tools.changed] };
      return;
    }

    messages.push({
      role: "assistant",
      content: roundText || null,
      tool_calls: ordered.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.args || "{}" } })),
    });
    // Every tool call gets its own `tool` message, in order.
    for (const call of ordered) {
      const result: ToolResult = call.result ?? { toolCallId: call.id, content: "ERRO: argumentos JSON inválidos ou incompletos — reenvie a chamada.", isError: true };
      messages.push({ role: "tool", tool_call_id: call.id, content: result.content });
    }
  }

  yield { type: "done", summary: summary.trim() || "Limite de etapas atingido — peça para continuar.", changedPaths: [...tools.changed] };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Offline mode: streams a complete reference project (gym management) so the canvas is explorable without keys. */
async function* streamTemplate(input: OsRunInput): AsyncGenerator<OsStreamEvent> {
  yield { type: "status", status: "thinking" };
  yield { type: "thought_start" };
  for (const word of `Modo demonstração da Engine Aetheron Core. Interpretando o pedido: "${input.prompt.slice(0, 140)}". Gerando o projeto de referência do Aetheron OS.`.split(" ")) {
    yield { type: "thought_delta", text: `${word} ` };
    await sleep(20);
  }

  if (input.errors.length === 0 && (input.workspace === "hardware" || wantsHardware(input.prompt))) {
    // Hardware request: stream the reference rover chassis through the real CAD pipeline.
    const spec = cadSpecSchema.parse(buildRoverCadSpec());
    const firmware = firmwareSpecSchema.parse(buildRoverFirmwareSpec());
    const mass = estimateMassProperties(spec);
    yield { type: "status", status: "tool" };
    const files = [...cadFilesFromSpec(spec, mass), ...firmwareFilesFromSpec(firmware)].map((f) => ({ ...f, language: languageFor(f.path) }));
    for (const file of files) {
      yield { type: "file_start", path: file.path };
      await sleep(150);
      yield { type: "file", file };
    }
    const summary = `[demonstração] Rover gerado: carcaça "${spec.name}" com ${spec.parts.length} peças (parafusos M3 padronizados, folga de ${spec.tolerance} mm, massa ≈ ${mass.totalMassG.toFixed(0)} g) e firmware ESP32 com parada de emergência por hardware, Wi-Fi/MQTT redundantes e watchdog. Veja a aba Carcaça 3D. O projeto sob medida exige a Engine Aetheron Core completa.`;
    yield { type: "status", status: "responding" };
    yield { type: "text_delta", text: summary };
    yield { type: "done", summary, changedPaths: files.map((f) => f.path), mock: true };
    return;
  }

  if (input.errors.length > 0 || input.files.length > 0) {
    const summary =
      "[demonstração] Recebi o pedido de alteração/correção, mas edições guiadas exigem a Engine Aetheron Core completa. O projeto atual foi mantido.";
    yield { type: "status", status: "responding" };
    yield { type: "text_delta", text: summary };
    yield { type: "done", summary, changedPaths: [], mock: true };
    return;
  }

  const { blueprint, files } = buildTemplateProject(input.prompt);
  yield { type: "blueprint", blueprint };
  yield { type: "status", status: "tool" };
  for (const file of files) {
    yield { type: "file_start", path: file.path };
    await sleep(120);
    yield { type: "file", file };
  }

  const summary = `[demonstração] Projeto "${blueprint.name}" gerado: ${files.length} arquivos — migração SQL com RLS, rotas de API, autenticação Supabase e protótipo navegável. Sistemas sob medida exigem a Engine Aetheron Core completa.`;
  yield { type: "status", status: "responding" };
  for (const word of summary.split(/(?<= )/)) {
    yield { type: "text_delta", text: word };
    await sleep(15);
  }
  yield { type: "done", summary, changedPaths: files.map((f) => f.path), mock: true };
}
