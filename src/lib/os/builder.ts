import "server-only";
import ts from "typescript";
import type { OsAuditItem } from "./types";

/**
 * AETHERON OS · Builder
 *
 * Quality gates for generated projects:
 *  1. validateGeneratedFile — syntax validation per file (TypeScript compiler for TS/TSX/JS,
 *     JSON.parse, the JSX inside preview.html, structural checks for SQL). A failing file is
 *     rejected back to the model with exact diagnostics (self-healing loop) instead of
 *     reaching the preview.
 *     Comments marking pending work or elided code (TODO, "// ...") are rejected the same way.
 *  2. auditProject — architecture completeness: the enterprise blueprint every generated SaaS
 *     must have (App Router shell, auth middleware, RLS on every table, shared Zod schemas,
 *     global state, shadcn/ui, Prisma, idempotent Stripe billing with quotas, security
 *     headers, preview).
 */

export interface Diagnostic {
  line: number;
  column: number;
  message: string;
}

/** Self-healing: attempts allowed per file before an invalid file is accepted with a warning. */
export const MAX_HEAL_ATTEMPTS = 3;

const SCRIPT_EXTENSIONS = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs"]);

/** Syntactic diagnostics only (transpileModule does no type checking); the file name picks TS/TSX/JS parsing. */
function syntaxDiagnostics(code: string, fileName: string, lineOffset = 0): Diagnostic[] {
  const { diagnostics = [] } = ts.transpileModule(code, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve, allowJs: true },
  });
  return diagnostics.slice(0, 10).map((d) => {
    const position = d.file && d.start !== undefined ? ts.getLineAndCharacterOfPosition(d.file, d.start) : { line: 0, character: 0 };
    return { line: position.line + 1 + lineOffset, column: position.character + 1, message: ts.flattenDiagnosticMessageText(d.messageText, "\n") };
  });
}

function jsonDiagnostics(content: string): Diagnostic[] {
  try {
    JSON.parse(content);
    return [];
  } catch (err) {
    const message = err instanceof Error ? err.message : "JSON inválido";
    const pos = Number(/position (\d+)/.exec(message)?.[1] ?? 0);
    const before = content.slice(0, pos).split("\n");
    return [{ line: before.length, column: (before[before.length - 1]?.length ?? 0) + 1, message }];
  }
}

/** Validates the JSX in `<script type="text/babel">` blocks of the live preview. */
function htmlDiagnostics(content: string, path: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  const re = /<script\b[^>]*type=["']text\/babel["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(content))) {
    const lineOffset = content.slice(0, match.index + match[0].indexOf(">") + 1).split("\n").length - 1;
    out.push(...syntaxDiagnostics(match[1], `${path}.tsx`, lineOffset));
  }
  if (!/<div[^>]+id=["']root["']/i.test(content) && /createRoot/.test(content)) {
    out.push({ line: 1, column: 1, message: 'createRoot é chamado, mas não existe <div id="root">.' });
  }
  return out;
}

/** Lightweight SQL structure check: balanced parentheses/quotes and terminated statements. */
function sqlDiagnostics(content: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  const code = content.replace(/--[^\n]*/g, (m) => " ".repeat(m.length));
  let depth = 0;
  let inQuote = false;
  let inDollar = false;
  let line = 1;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (ch === "\n") line++;
    if (!inQuote && code.startsWith("$$", i)) {
      inDollar = !inDollar;
      i++;
      continue;
    }
    if (inDollar) continue;
    if (ch === "'") inQuote = !inQuote;
    if (inQuote) continue;
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth < 0) {
      out.push({ line, column: 1, message: "Parêntese de fechamento sem abertura." });
      depth = 0;
    }
  }
  if (inQuote) out.push({ line, column: 1, message: "String SQL não terminada (aspas simples)." });
  if (inDollar) out.push({ line, column: 1, message: "Bloco $$ não terminado." });
  if (depth > 0) out.push({ line, column: 1, message: `${depth} parêntese(s) sem fechamento.` });
  const trimmed = code.trim();
  if (trimmed && !trimmed.endsWith(";")) out.push({ line, column: 1, message: "Última instrução SQL sem ';'." });
  return out;
}

/**
 * Production-completeness gate: pending-work markers and elided code ("// ...", "rest of the
 * code") mean the file is not finished. Only comments are inspected, never strings or JSX text.
 */
const PLACEHOLDER_COMMENT =
  /^\s*(?:\/\/|\/\*+|\*|--|#)\s*(?:.*\b(?:TODO|FIXME|XXX|HACK)\b|\.{3}\s*$|\.{3}\s*\*\/|.*\b(?:rest of (?:the )?code|restante do c[óo]digo|implement(?:e|ar)? (?:aqui|here)|your code here|seu c[óo]digo aqui|add (?:more|logic) here|adicione (?:mais|a l[óo]gica) aqui)\b)/i;

function placeholderDiagnostics(content: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  content.split("\n").forEach((line, i) => {
    if (out.length < 5 && PLACEHOLDER_COMMENT.test(line)) {
      out.push({ line: i + 1, column: 1, message: `Marcador de pendência/código omitido: "${line.trim().slice(0, 80)}". Escreva a implementação completa.` });
    }
  });
  return out;
}

export function validateGeneratedFile(path: string, content: string): Diagnostic[] {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (SCRIPT_EXTENSIONS.has(ext)) return [...syntaxDiagnostics(content, path), ...placeholderDiagnostics(content)].slice(0, 10);
  if (ext === "json") return jsonDiagnostics(content);
  if (ext === "html") return htmlDiagnostics(content, path);
  if (ext === "sql") return [...sqlDiagnostics(content), ...placeholderDiagnostics(content)].slice(0, 10);
  if (ext === "prisma") return placeholderDiagnostics(content);
  return [];
}

export function formatDiagnostics(path: string, diagnostics: Diagnostic[]): string {
  return diagnostics.map((d) => `${path}:${d.line}:${d.column} — ${d.message}`).join("\n");
}

// ── Architecture audit ─────────────────────────────────────────────

export type AuditItem = OsAuditItem;

/** Tables created in SQL without a matching `enable row level security`. */
function tablesWithoutRls(sql: string): string[] {
  const created = [...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/gi)].map((m) => m[1].toLowerCase());
  const secured = new Set(
    [...sql.matchAll(/alter\s+table\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s+enable\s+row\s+level\s+security/gi)].map((m) => m[1].toLowerCase()),
  );
  return created.filter((t) => !secured.has(t));
}

export function auditProject(files: { path: string; content: string }[]): AuditItem[] {
  const paths = files.map((f) => f.path);
  const has = (re: RegExp) => paths.some((p) => re.test(p));
  const contentOf = (re: RegExp) =>
    files
      .filter((f) => re.test(f.path))
      .map((f) => f.content)
      .join("\n");
  const sql = contentOf(/^supabase\/migrations\/.+\.sql$/);
  const missingRls = tablesWithoutRls(sql);
  const allCode = contentOf(/\.(ts|tsx)$/);

  return [
    { id: "app-router", label: "Shell Next.js 14 App Router", ok: has(/^app\/layout\.tsx$/) && has(/^app\/(\(.+\)\/)?page\.tsx$|^app\/.+\/page\.tsx$/), hint: "app/layout.tsx e páginas em app/**/page.tsx" },
    { id: "auth", label: "Autenticação Supabase + middleware", ok: has(/^middleware\.ts$/) && has(/^app\/login\//), hint: "middleware.ts protegendo rotas e app/login" },
    { id: "migration", label: "Migração SQL", ok: sql.length > 0, hint: "supabase/migrations/0001_*.sql" },
    {
      id: "rls",
      label: "RLS em todas as tabelas",
      ok: sql.length > 0 && missingRls.length === 0,
      hint: missingRls.length > 0 ? `tabelas sem RLS: ${missingRls.join(", ")}` : "alter table … enable row level security + políticas",
    },
    { id: "zod", label: "Schemas Zod compartilhados", ok: has(/^lib\/(validation|schemas?)\//) && /from ["']zod["']/.test(allCode), hint: "lib/validation/*.ts usados por formulários e rotas de API" },
    { id: "state", label: "Estado global", ok: /from ["']zustand["']/.test(allCode) || /createContext\(/.test(allCode), hint: "lib/store/*.ts (zustand) para sessão/organização/UI" },
    { id: "api", label: "Rotas de API validadas", ok: has(/^app\/api\/.+\/route\.ts$/) && /\.safeParse\(|\.parse\(/.test(contentOf(/^app\/api\//)), hint: "app/api/<entidade>/route.ts com zod" },
    {
      id: "ui",
      label: "Design system shadcn/ui",
      ok: has(/^components\/ui\/.+\.tsx$/) && has(/^lib\/utils\.ts$/),
      hint: "components/ui/*.tsx (button, input, card, table…) e lib/utils.ts com cn()",
    },
    {
      id: "prisma",
      label: "Prisma ORM",
      ok: has(/^prisma\/schema\.prisma$/) && /PrismaClient/.test(contentOf(/^lib\/db\.ts$/)),
      hint: "prisma/schema.prisma espelhando as tabelas e lib/db.ts com o PrismaClient singleton",
    },
    {
      id: "billing",
      label: "Stripe com webhook idempotente",
      ok: (() => {
        const webhook = contentOf(/^app\/api\/webhooks\/stripe\/route\.ts$/);
        return /constructEvent/.test(webhook) && /req(uest)?\.text\(\)/.test(webhook) && /stripe_events/i.test(sql + webhook + allCode) && has(/^app\/api\/billing\/checkout\/route\.ts$/);
      })(),
      hint: "app/api/webhooks/stripe/route.ts (corpo cru + constructEvent + tabela stripe_events), app/api/billing/checkout",
    },
    {
      id: "actions",
      label: "Server Actions com Result + React Hook Form",
      ok:
        /["']use server["']/.test(allCode) &&
        has(/^lib\/result\.ts$/) &&
        /success:\s*(true|false)/.test(contentOf(/^lib\/result\.ts$/)) &&
        /from ["']react-hook-form["']/.test(allCode) &&
        /zodResolver/.test(allCode),
      hint: 'lib/result.ts (Result<T>), app/(app)/<funcionalidade>/actions.ts com "use server" e formulários com useForm + zodResolver',
    },
    {
      id: "transactions",
      label: "RPC transacional com FOR UPDATE",
      ok: /for\s+update/i.test(sql) && /create\s+(or\s+replace\s+)?function/i.test(sql),
      hint: "função PL/pgSQL (ex.: consume_credits) com select … for update para saldos, créditos e cotas",
    },
    { id: "quota", label: "Cotas por plano", ok: has(/^lib\/billing\/(quota|plans)\.ts$/) && /usage_counters|assertQuota/i.test(sql + allCode), hint: "lib/billing/plans.ts, lib/billing/quota.ts e tabela usage_counters" },
    {
      id: "security",
      label: "Cabeçalhos de segurança (OWASP)",
      ok: /Content-Security-Policy/i.test(contentOf(/^next\.config\.(mjs|js|ts)$/)) && /Strict-Transport-Security/i.test(contentOf(/^next\.config\.(mjs|js|ts)$/)),
      hint: "next.config.mjs com CSP, HSTS, X-Frame-Options, nosniff, Referrer-Policy e Permissions-Policy",
    },
    { id: "preview", label: "Protótipo navegável", ok: has(/^preview\.html$/), hint: "preview.html autocontido" },
  ];
}

/** True when the project looks like a generated SaaS (not a hardware-only request). */
export function isSoftwareProject(paths: string[]): boolean {
  return paths.some((p) => /^(app\/|package\.json$|preview\.html$|supabase\/)/.test(p));
}
