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
 *  2. auditProject — architecture completeness: the enterprise blueprint every generated SaaS
 *     must have (App Router shell, auth middleware, RLS on every table, shared Zod schemas,
 *     global state, preview).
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

export function validateGeneratedFile(path: string, content: string): Diagnostic[] {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (SCRIPT_EXTENSIONS.has(ext)) return syntaxDiagnostics(content, path);
  if (ext === "json") return jsonDiagnostics(content);
  if (ext === "html") return htmlDiagnostics(content, path);
  if (ext === "sql") return sqlDiagnostics(content);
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
    { id: "preview", label: "Protótipo navegável", ok: has(/^preview\.html$/), hint: "preview.html autocontido" },
  ];
}

/** True when the project looks like a generated SaaS (not a hardware-only request). */
export function isSoftwareProject(paths: string[]): boolean {
  return paths.some((p) => /^(app\/|package\.json$|preview\.html$|supabase\/)/.test(p));
}
