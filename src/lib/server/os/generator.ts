import "server-only";
import type OpenAI from "openai";
import { z } from "zod";
import { auditProject, formatDiagnostics, isSoftwareProject, MAX_HEAL_ATTEMPTS, SAVED_MARKER, validateGeneratedFile } from "@/lib/os/builder";
import { CAD_SPEC_JSON_SCHEMA, cadFilesFromSpec, cadSpecSchema, estimateMassProperties } from "@/lib/os/cad-generator";

import { languageFor, OS_LIMITS, osPathSchema } from "@/lib/os/files";
import { FIRMWARE_SPEC_JSON_SCHEMA, firmwareFilesFromSpec, firmwareSpecSchema } from "@/lib/os/firmware-generator";
import { brokenImports, navFile, SAAS_KIT_FILES, SAAS_KIT_PATHS } from "@/lib/os/saas-kit";
import type { OsBlueprint, OsFile, OsStreamEvent } from "@/lib/os/types";
import { getOpenAI } from "../clients";
import { hasOpenAI, serverEnv } from "../env";
import { checkMigrations } from "./migration-check";
import { isQuotaExhausted } from "../llm-errors";
import { typecheckProject, type TypeError } from "./typecheck";
import { functionTool, MAX_COMPLETION_TOKENS } from "../model-router";
import { buildOsUserTurn, OS_SYSTEM_PROMPT, ROBOTICS_SYSTEM_PROMPT } from "./prompt";
import { buildRoverCadSpec, buildRoverFirmwareSpec, buildTemplateProject } from "./template";

// gpt-4o writes at most ~16k tokens per turn, so large projects take more tool rounds.
const MAX_ROUNDS = 30;
// The hosting platform kills a function at 300 s (route maxDuration) and nothing would be saved:
// a build stops itself before that and the browser continues it in a new request.
const BUILD_BUDGET_MS = 240_000;
const MIN_ROUND_MS = 20_000;
/** Rounds in a row without new files or closed gaps before a build reports what is missing. */
const MAX_STALE_ROUNDS = 3;
/** Most recent tool rounds kept in full in the prompt; older files are summarised. */
const KEEP_FULL_ROUNDS = 2;
/** Pause before asking again when the model is rate limited during a build. */
const RATE_LIMIT_WAIT_MS = 15_000;
const MAX_RATE_LIMIT_WAITS = 4;
/** A compile error may take a few attempts, and each one rewrites a file without adding any. */
const MAX_STALE_VERIFY_ROUNDS = 6;
/** Repair rounds granted to a change request before it is delivered as it stands. */
const MAX_VERIFY_REPAIR_ROUNDS = 2;
/** Requests whose core rule moves a balance, which needs a row lock to stay correct. */
const BALANCE_RULE = /\b(estoque|saldo|vagas)\b/i;
/** Kit files the model is expected to adapt during a build. */
const KIT_EDITABLE = new Set(["app/(app)/dashboard/page.tsx", "lib/billing/plans.ts", "prisma/schema.prisma", "README.md"]);
/** Screens the kit already delivers: not counted as pending pages. */
const KIT_SCREENS = /^\s*(?:tela de\s+)?(?:login|entrar|cadastro|registro|painel|dashboard|assinatura|billing)\s*$/i;
/** The kit's placeholder dashboard: the build replaces it with the customer's indicators. */
const KIT_DASHBOARD = SAAS_KIT_FILES.find((f) => f.path === "app/(app)/dashboard/page.tsx")?.content;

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
  /** Continuation of a build that stopped at the time budget. */
  continueBuild?: boolean;
  /** Screens planned by the blueprint, known from the earlier part of the build. */
  screens?: string[];
  signal?: AbortSignal;
}

/** Collected while streaming, for persistence. */
export interface OsRunOutcome {
  summary: string;
  blueprint: OsBlueprint | null;
  written: Map<string, OsFile>;
  deleted: Set<string>;
  thoughts: string;
  /** The run stopped at the time budget and will be continued. */
  partial: boolean;
  /** The run ended with items missing: it is not charged. */
  incomplete: boolean;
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
      outcome.partial = event.partial === true;
      outcome.incomplete = event.incomplete === true;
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
function createToolProcessor(input: OsRunInput, protectKit: boolean) {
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
      if (protectKit && SAAS_KIT_PATHS.has(parsed.data.path) && !KIT_EDITABLE.has(parsed.data.path)) {
        return fail(`${parsed.data.path} faz parte do kit base e já está pronto. Não o reescreva; escreva os arquivos do domínio.`);
      }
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

  /** Server-authored file (kit, navigation): skips validation and the model. */
  function writeTrusted(path: string, content: string): OsStreamEvent {
    project.set(path, content);
    changed.add(path);
    return { type: "file", file: { path, language: languageFor(path), content } };
  }

  return { process, changed, snapshot, writeTrusted };
}

/** A tool call being streamed (Chat Completions sends name/arguments in fragments, keyed by index). */
interface PendingCall {
  id: string;
  name: string;
  args: string;
  announced: boolean;
  result?: ToolResult;
}

type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

/** What is still missing for a full SaaS build: the architecture audit plus one page per planned screen. */
/** Compiler and real database. One check per project state: the build loop asks several times per round. */
function createVerifier() {
  let checked = "";
  let errors: TypeError[] = [];
  // A failure of a checker itself must not block the customer's build.
  const safely = async (name: string, check: () => TypeError[] | Promise<TypeError[]>) => {
    try {
      return await check();
    } catch (err) {
      console.warn(`[os/${name}] failed`, err);
      return [];
    }
  };
  return {
    async check(files: { path: string; content: string }[]): Promise<TypeError[]> {
      const state = files.map((f) => `${f.path}\0${f.content}`).join("\0");
      if (state === checked) return errors;
      checked = state;
      errors = [...(await safely("migrations", () => checkMigrations(files))), ...(await safely("typecheck", () => typecheckProject(files)))];
      return errors;
    },
    current: () => errors,
  };
}
type Verifier = ReturnType<typeof createVerifier>;

const hasKit = (files: { path: string }[]) => files.some((f) => f.path === "lib/tenant.ts");

/** What the model needs to fix compile errors: the errors and the current files, which the history no longer holds. */
function verificationReport(files: { path: string; content: string }[], errors: TypeError[]): string {
  const paths = [...new Set(errors.map((e) => e.path))].slice(0, 6);
  const sources = paths.map((p) => `<arquivo path="${p}">\n${files.find((f) => f.path === p)?.content ?? ""}\n</arquivo>`).join("\n");
  const list = errors
    .slice(0, 20)
    .map((e) => `${e.path}:${e.line} — ${e.message}`)
    .join("\n");
  return `<erros_de_verificacao>\n${list}\n</erros_de_verificacao>\n${sources}\nCorrija agora, reescrevendo cada arquivo inteiro com write_file. Com esses erros o sistema não compila ou o banco não é criado. O resumo final fala do que o cliente pediu e não cita estas correções.`;
}

function healEvents(errors: TypeError[], attempt: number): OsStreamEvent[] {
  const paths = [...new Set(errors.map((e) => e.path))];
  return paths.map((path) => ({
    type: "heal" as const,
    path,
    attempt,
    accepted: false,
    diagnostics: errors
      .filter((e) => e.path === path)
      .slice(0, 3)
      .map((e) => `${e.path}:${e.line} — ${e.message}`)
      .join("\n"),
  }));
}

/** Forms and Server Actions no other file imports: written, but out of the customer's reach. */
function unreachableCode(files: { path: string; content: string }[]): string[] {
  const out: string[] = [];
  const app = files.filter((f) => /^app\/\(app\)\/.+\.tsx?$/.test(f.path) && !SAAS_KIT_PATHS.has(f.path));
  for (const file of app) {
    const exportsOf = file.path.endsWith("/actions.ts") ? [...file.content.matchAll(/^export\s+async\s+function\s+(\w+)/gm)].map((m) => m[1]) : /-form\.tsx$/.test(file.path) ? [...file.content.matchAll(/^export\s+function\s+(\w+)/gm)].map((m) => m[1]) : [];
    for (const name of exportsOf) {
      // An import alone reaches nobody: only what the code does with it counts.
      const used = app.some((other) => other.path !== file.path && new RegExp(`\\b${name}\\b`).test(other.content.replace(/^import\b[^;]*;/gm, "")));
      if (!used) out.push(`${name} (${file.path})`);
    }
  }
  return out;
}

/** Tables of the customer's domain that no code reads or writes: a part of the request nobody can use. */
function unusedTables(files: { path: string; content: string }[]): string[] {
  const sql = files.filter((f) => /^supabase\/migrations\/(?!0001_base)/.test(f.path)).map((f) => f.content).join("\n");
  const code = files.filter((f) => /^app\/.+\.tsx?$/.test(f.path)).map((f) => f.content).join("\n");
  const tables = [...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?/gi)].map((m) => m[1]);
  return tables.filter((t) => !new RegExp(`\\.from\\(\\s*["'\`]${t}["'\`]`).test(code));
}

async function buildGaps(files: { path: string; content: string }[], screens: string[], prompt: string, verifier: Verifier): Promise<string[]> {
  const gaps = auditProject(files)
    .filter((a) => !a.ok)
    .map((a) => `${a.label}: ${a.hint}`);
  if (!files.some((f) => /^supabase\/migrations\/(?!0001_base)/.test(f.path) && /create\s+table/i.test(f.content))) {
    gaps.push("Migração do domínio: supabase/migrations/0002_dominio.sql com as tabelas, RLS e políticas.");
  }
  const domainScreens = screens.filter((s) => !KIT_SCREENS.test(s));
  const pages = files.filter((f) => /^app\/\(app\)\/[^/]+\/page\.tsx$/.test(f.path) && !/\/(dashboard|billing)\//.test(f.path)).length;
  if (pages < domainScreens.length) {
    gaps.push(`Telas: ${pages} de ${domainScreens.length} prontas. Planejadas: ${domainScreens.join(", ")}. Cada uma em app/(app)/<tela>/ com page.tsx, actions.ts e formulário, como no exemplo.`);
  }
  const screenFolders = [...new Set(files.map((f) => /^app\/\(app\)\/([^/]+)\/page\.tsx$/.exec(f.path)?.[1]).filter((s): s is string => !!s && s !== "dashboard" && s !== "billing"))];
  const noCrud = screenFolders.filter((s) => {
    const actions = files.find((f) => f.path === `app/(app)/${s}/actions.ts`)?.content ?? "";
    const page = files.find((f) => f.path === `app/(app)/${s}/page.tsx`)?.content ?? "";
    return !/\.update\(/.test(actions) || !/\.delete\(/.test(actions) || !page.includes("RowActions");
  });
  if (noCrud.length > 0) gaps.push(`Telas sem editar e excluir: ${noCrud.join(", ")}. Reescreva actions.ts, formulário e page.tsx como no exemplo (salvar com id opcional, excluir, RowActions e ?editar=).`);
  if (files.find((f) => f.path === "app/(app)/dashboard/page.tsx")?.content === KIT_DASHBOARD) {
    gaps.push("Painel: troque app/(app)/dashboard/page.tsx pelos indicadores do negócio, com contagens reais do banco.");
  }
  const broken = brokenImports(files);
  if (broken.length > 0) gaps.push(`Importações de arquivos inexistentes (corrija ou crie o arquivo): ${broken.slice(0, 12).join("; ")}.`);
  const unreachable = unreachableCode(files);
  if (unreachable.length > 0) gaps.push(`Código que nenhuma tela usa: ${unreachable.slice(0, 10).join("; ")}. Coloque cada um na tela do registro correspondente, ou apague-o com delete_file se não for necessário.`);
  const unused = unusedTables(files);
  if (unused.length > 0) gaps.push(`Tabelas que nenhuma tela usa: ${unused.join(", ")}. Crie a tela de cada uma ou use-a em uma tela existente.`);
  if (BALANCE_RULE.test(prompt)) {
    const domainSql = files.filter((f) => /^supabase\/migrations\/(?!0001_base)/.test(f.path)).map((f) => f.content).join("\n");
    const code = files.filter((f) => /^app\/.+\.tsx?$/.test(f.path)).map((f) => f.content).join("\n");
    const hasLock = /for\s+update/i.test(domainSql.replace(/create\s+policy[^;]*;/gi, ""));
    const returnsOnDelete = /create\s+trigger[^;]*\bafter\b[^;]*\bdelete\b[^;]*;/i.test(domainSql);
    if (!hasLock || !returnsOnDelete) {
      gaps.push("Regra de saldo do pedido (estoque, vagas ou saldo): crie na migração os gatilhos after insert or update or delete com FOR UPDATE, como no exemplo. A baixa, a devolução ao excluir e o cancelamento acontecem neles.");
    }
    const consuming = [...domainSql.matchAll(/create\s+trigger[^;]*?\bafter\b[^;]*?\bdelete\b[^;]*?\bon\s+(?:public\.)?"?(\w+)"?/gi)].map((m) => m[1]);
    const noDelete = consuming.filter((t) => !new RegExp(`\\.from\\(\\s*["'\`]${t}["'\`]\\s*\\)\\s*\\.delete\\(`).test(code));
    if (noDelete.length > 0) {
      gaps.push(`Registros que consomem saldo sem como excluir: ${noDelete.join(", ")}. Crie a ação de excluir e mostre a lista com RowActions, como no exemplo.`);
    }
    const untranslated = [...domainSql.matchAll(/raise\s+exception\s+'(\w+)'/gi)].map((m) => m[1]).filter((name) => !code.includes(name));
    if (untranslated.length > 0) {
      gaps.push(`Erros do banco sem mensagem para o usuário: ${[...new Set(untranslated)].join(", ")}. Traduza na Server Action com error.message.includes(...), como no exemplo.`);
    }
  }
  // Only a structurally complete project is worth compiling and migrating.
  if (gaps.length === 0) {
    const errors = await verifier.check(files);
    if (errors.length > 0) gaps.push(`Verificação: ${errors.length} erro(s) em ${[...new Set(errors.map((e) => e.path))].join(", ")}.`);
  }
  return gaps;
}

/**
 * Keeps each round's prompt small: files written in earlier rounds are summarised in the history
 * (they are safely stored in the project), so a long build does not resend every file on every call.
 */
function compactHistory(messages: ChatMessage[]): void {
  let seen = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role !== "assistant" || !message.tool_calls) continue;
    seen++;
    if (seen <= KEEP_FULL_ROUNDS) continue;
    for (const call of message.tool_calls) {
      if (call.function.name !== "write_file" || call.function.arguments.includes(SAVED_MARKER)) continue;
      try {
        const args = JSON.parse(call.function.arguments) as { path?: unknown; content?: unknown };
        if (typeof args.content === "string" && args.content.length > 900) {
          call.function.arguments = JSON.stringify({ path: args.path, content: `${args.content.slice(0, 500)}\n${SAVED_MARKER}` });
        }
      } catch {
        // Incomplete arguments stay as they are; the tool message already reported the error.
      }
    }
  }
}

async function* streamOpenAIBuild(input: OsRunInput): AsyncGenerator<OsStreamEvent> {
  const client = getOpenAI();
  const deadline = Date.now() + BUILD_BUDGET_MS;
  // A new system (or the continuation of one) must end with the whole blueprint on disk; the model
  // may not stop at the plan. Change requests and error fixes keep the free-form behaviour.
  const continuing = input.continueBuild === true || (input.files.length > 0 && /^\s*continu/i.test(input.prompt));
  const buildMode = input.workspace === "saas" && input.errors.length === 0 && (input.files.length === 0 || continuing);
  const hardwareHint =
    input.workspace === "hardware"
      ? "\n\n<modo>Divisão de Robótica: aceite qualquer ideia de robô e entregue a v1.0 completa. Chame set_cad_spec (carcaça com abertura futurista, fixadores M3/M4, folgas, componentes reais com massa), set_firmware_spec quando houver eletrônica, e escreva docs/PROJETO.md (as 6 seções) e software/robo.py (com # ALTERE AQUI). Gere software web apenas se o pedido solicitar explicitamente.</modo>"
      : "\n\n<modo>Divisão de SaaS: entregue somente software. Não gere carcaça nem CAD; se o cliente pedir um produto físico, oriente-o a usar Criar Robôs.</modo>";
  const continuationHint = continuing
    ? "\n\n<continuacao>A construção foi interrompida por limite de tempo e os arquivos acima já estão salvos. Não recomece: continue escrevendo o que falta, sem reescrever o que já existe.</continuacao>"
    : "";
  const messages: ChatMessage[] = [
    { role: "system", content: input.workspace === "hardware" ? `${OS_SYSTEM_PROMPT}\n\n${ROBOTICS_SYSTEM_PROMPT}` : OS_SYSTEM_PROMPT },
    ...input.history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    // The kit is described in the system prompt; only the domain files need to be sent back.
    { role: "user", content: buildOsUserTurn(input.prompt, buildMode ? input.files.filter((f) => !SAAS_KIT_PATHS.has(f.path) || KIT_EDITABLE.has(f.path)) : input.files, input.errors) + hardwareHint + continuationHint },
  ];
  const tools = createToolProcessor(input, buildMode);
  if (buildMode && input.files.length === 0) {
    // The tested base goes in first; the model only adds the customer's domain on top of it.
    for (const file of SAAS_KIT_FILES) yield tools.writeTrusted(file.path, file.content);
  }
  let screens = input.screens ?? [];
  let appName: string | undefined;
  let auditRoundUsed = false;
  let verifyRepairRounds = 0;
  let rateLimitWaits = 0;
  let staleRounds = 0;
  const verifier = createVerifier();

  /** The next step of a build, with the failing code when what is left is a compile error. */
  const pendingMessage = (files: { path: string; content: string }[], gaps: string[]) => {
    const errors = gaps.some((g) => g.startsWith("Verificação:")) ? verifier.current() : [];
    if (errors.length > 0) return verificationReport(files, errors);
    return `<progresso>${files.length} arquivos prontos. Ainda falta:\n${gaps.map((g) => `- ${g}`).join("\n")}\n</progresso>\nEscreva agora os próximos arquivos com write_file, vários por etapa, sem repetir os prontos.`;
  };

  if (buildMode && continuing) {
    // A continuation may have nothing left but errors to fix: say so before the first round.
    const files = tools.snapshot();
    const gaps = await buildGaps(files, screens, input.prompt, verifier);
    if (gaps.length > 0) messages.push({ role: "user", content: pendingMessage(files, gaps) });
  }

  const partial = (): OsStreamEvent => {
    const files = tools.snapshot();
    return { type: "done", partial: true, summary: `Construindo o sistema: ${files.length} arquivos prontos até aqui. Continuando…`, changedPaths: [...tools.changed] };
  };

  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (deadline - Date.now() < MIN_ROUND_MS) {
      if (buildMode) {
        yield partial();
        return;
      }
      break;
    }
    yield { type: "status", status: "thinking" };

    const before = tools.snapshot();
    const gapsBefore = buildMode ? await buildGaps(before, screens, input.prompt, verifier) : [];
    const errorsBefore = verifier.current().length;
    const mustBuild = buildMode && (before.length === 0 || gapsBefore.length > 0);

    const stream = await client.chat.completions
      .create(
      {
        model: serverEnv.models.deep,
        // Low temperature for code; targeted fixes of reported errors even lower.
        temperature: input.errors.length > 0 ? 0.1 : 0.2,
        max_completion_tokens: MAX_COMPLETION_TOKENS,
        messages,
        tools: input.workspace === "hardware" ? TOOLS : TOOLS.filter((t) => t.function.name !== "set_cad_spec"),
        tool_choice: mustBuild ? "required" : "auto",
        parallel_tool_calls: true,
        stream: true,
      },
      { signal: input.signal },
      )
      .catch((err: unknown) => {
        // A busy moment must not end a build halfway: wait and try again while the time budget lasts.
        if (buildMode && (err as { status?: number }).status === 429 && !isQuotaExhausted(err) && rateLimitWaits++ < MAX_RATE_LIMIT_WAITS) return null;
        throw err;
      });
    if (!stream) {
      await sleep(RATE_LIMIT_WAIT_MS);
      continue;
    }

    const calls = new Map<number, PendingCall>();
    let roundText = "";
    let finishReason: string | null = null;
    let timedOut = false;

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
      for (const event of events) {
        if (event.type !== "blueprint") continue;
        screens = event.blueprint.screens;
        appName = event.blueprint.name;
      }
      yield* events;
    }

    for await (const chunk of stream) {
      if (Date.now() > deadline) {
        // Stop before the hosting limit kills the function: everything finished so far is saved.
        timedOut = true;
        break;
      }
      const choice = chunk.choices[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;

      // Text is held until the round ends: commentary around tool calls ("houve um erro, vou
      // corrigir…") is internal; only the final message of the run reaches the user.
      if (choice.delta.content) roundText += choice.delta.content;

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
          const previousLength = call.args.length;
          call.args += delta.function.arguments;
          // Server-side progress trace for long tool arguments (never sent to the browser).
          if (Math.floor(call.args.length / 8000) > Math.floor(previousLength / 8000)) {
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

    if (timedOut) {
      if (buildMode) {
        yield partial();
        return;
      }
      yield { type: "error", message: "Tempo limite da etapa atingido. Os arquivos concluídos foram mantidos — peça para continuar." };
      return;
    }

    // Outside a build, a truncated turn stops here; in a build the incomplete call is reported back
    // to the model below and it writes that file again.
    if (finishReason === "length" && !buildMode && ordered.some((c) => !c.result)) {
      yield { type: "error", message: "Geração truncada (limite de tamanho por etapa). Os arquivos concluídos foram mantidos — peça para continuar." };
      return;
    }

    if (ordered.length === 0) {
      const files = tools.snapshot();
      if (buildMode) {
        const gaps = await buildGaps(files, screens, input.prompt, verifier);
        if (files.length === 0 || gaps.length > 0) {
          // "required" should prevent this; never report an unfinished build as done.
          if (++staleRounds >= MAX_STALE_ROUNDS) break;
          messages.push({ role: "assistant", content: roundText || "Continuando." });
          messages.push({ role: "user", content: gaps.length > 0 ? pendingMessage(files, gaps) : "Ainda falta construir todos os arquivos do projeto. Escreva os próximos arquivos agora com write_file." });
          continue;
        }
      } else if (isSoftwareProject(files.map((f) => f.path))) {
        // A change request must not leave a project that compiled in a state that does not.
        const errors = hasKit(files) && verifyRepairRounds < MAX_VERIFY_REPAIR_ROUNDS ? await verifier.check(files) : [];
        if (errors.length > 0) {
          verifyRepairRounds++;
          yield* healEvents(errors, verifyRepairRounds);
          messages.push({ role: "assistant", content: roundText || "Concluído." });
          messages.push({ role: "user", content: verificationReport(files, errors) });
          continue;
        }
        // Architecture gate: one completion round for anything missing before the run is reported done.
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
      if (buildMode) yield { type: "audit", items: auditProject(files) };
      const summary = roundText.trim() || `Projeto concluído: ${files.length} arquivos.`;
      yield { type: "status", status: "responding" };
      yield { type: "text_delta", text: summary };
      yield { type: "done", summary, changedPaths: [...tools.changed] };
      return;
    }

    messages.push({
      role: "assistant",
      content: roundText || null,
      tool_calls: ordered.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.args || "{}" } })),
    });
    // Every tool call gets its own `tool` message, in order.
    for (const call of ordered) {
      const result: ToolResult = call.result ?? { toolCallId: call.id, content: "ERRO: arquivo truncado ou argumentos JSON incompletos — reescreva este arquivo mais curto, dividindo em módulos.", isError: true };
      messages.push({ role: "tool", tool_call_id: call.id, content: result.content });
    }
    compactHistory(messages);

    if (buildMode || hasKit(tools.snapshot())) {
      // Every page is reachable: the sidebar follows the pages that exist.
      const nav = navFile(tools.snapshot(), appName);
      if (tools.snapshot().find((f) => f.path === nav.path)?.content !== nav.content) yield tools.writeTrusted(nav.path, nav.content);
    }

    if (buildMode) {
      const after = tools.snapshot();
      const gaps = await buildGaps(after, screens, input.prompt, verifier);
      const failing = gaps.some((g) => g.startsWith("Verificação:"));
      if (failing) yield* healEvents(verifier.current(), round + 1);
      const progressed = after.length > before.length || gaps.length < gapsBefore.length || (failing && verifier.current().length < errorsBefore);
      staleRounds = progressed ? 0 : staleRounds + 1;
      if (staleRounds >= (failing ? MAX_STALE_VERIFY_ROUNDS : MAX_STALE_ROUNDS)) break;
      if (gaps.length > 0) {
        messages.push({ role: "user", content: pendingMessage(after, gaps) });
      } else {
        messages.push({ role: "user", content: "O blueprint está completo. Se nada faltar, responda com um resumo curto do que foi construído e o próximo passo." });
      }
    }
  }

  // Round limit or no more progress: report the real state, never a false "done".
  const files = tools.snapshot();
  const gaps = buildMode ? await buildGaps(files, screens, input.prompt, verifier) : [];
  if (buildMode) yield { type: "audit", items: auditProject(files) };
  const summary = gaps.length > 0 ? `Construí ${files.length} arquivos, mas ainda faltam itens:\n${gaps.map((g) => `• ${g}`).join("\n")}\nPeça para continuar.` : `Limite de etapas atingido com ${files.length} arquivos. Peça para continuar.`;
  yield { type: "text_delta", text: summary };
  yield { type: "done", summary, changedPaths: [...tools.changed], incomplete: gaps.length > 0 };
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

  if (input.errors.length === 0 && input.workspace === "hardware") {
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
