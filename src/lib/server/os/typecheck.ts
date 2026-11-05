import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { SAAS_KIT_FILES, SAAS_KIT_PATHS } from "@/lib/os/saas-kit";

/**
 * AETHERON OS · Type gate
 *
 * Runs the real TypeScript checker over a generated SaaS, in memory, before it is delivered. The
 * project lives under a virtual folder of this app, so its imports resolve against this app's
 * node_modules (see outputFileTracingIncludes in next.config.mjs: the declarations must be deployed).
 * Only the customer's domain code is reported; the kit is tested on its own.
 */

export interface TypeError {
  path: string;
  line: number;
  message: string;
}

const ROOT = process.cwd();
const VIRTUAL_ROOT = path.join(ROOT, ".aetheron-generated");
const NODE_MODULES = path.join(ROOT, "node_modules");
/** Kit file the model is expected to replace: its errors are the model's to fix. */
const EDITABLE_CODE = new Set(["app/(app)/dashboard/page.tsx"]);
/** Without these declarations every file would report false errors, so the gate stays off. */
const REQUIRED_TYPES = ["@types/react/index.d.ts", "zod/package.json", "react-hook-form/package.json", "next/package.json", "@supabase/supabase-js/package.json"];
const CANNOT_FIND_MODULE = 2307;

const OPTIONS: ts.CompilerOptions = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  esModuleInterop: true,
  resolveJsonModule: true,
  isolatedModules: true,
  jsx: ts.JsxEmit.Preserve,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ["lib.dom.d.ts", "lib.dom.iterable.d.ts", "lib.esnext.d.ts"],
  baseUrl: VIRTUAL_ROOT,
  paths: { "@/*": ["./*"] },
  types: ["node"],
  typeRoots: [path.join(NODE_MODULES, "@types")],
};

const kitDependencies: Set<string> = (() => {
  const manifest = SAAS_KIT_FILES.find((f) => f.path === "package.json")?.content ?? "{}";
  const { dependencies } = JSON.parse(manifest) as { dependencies?: Record<string, string> };
  return new Set(Object.keys(dependencies ?? {}));
})();

/** Declarations on disk do not change while the server runs: parsing them once saves most of the time. */
const sourceCache = new Map<string, ts.SourceFile>();

export function canTypecheck(): boolean {
  return REQUIRED_TYPES.every((p) => existsSync(path.join(NODE_MODULES, p))) && existsSync(ts.getDefaultLibFilePath(OPTIONS));
}

/** Compile errors of a generated project's own code; [] when clean or when the check cannot run. */
export function typecheckProject(files: { path: string; content: string }[]): TypeError[] {
  if (!canTypecheck()) {
    console.warn("[os/typecheck] declarations not available; check skipped");
    return [];
  }
  const started = Date.now();
  const virtual = new Map(files.filter((f) => /\.(ts|tsx|json)$/.test(f.path)).map((f) => [path.join(VIRTUAL_ROOT, f.path), f.content]));
  const own = files.filter((f) => /\.tsx?$/.test(f.path) && (!SAAS_KIT_PATHS.has(f.path) || EDITABLE_CODE.has(f.path)));
  if (own.length === 0) return [];

  const host = ts.createCompilerHost(OPTIONS);
  const isVirtualDir = (dir: string) => dir === VIRTUAL_ROOT || [...virtual.keys()].some((f) => f.startsWith(dir + path.sep));
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  const directoryExists = host.directoryExists?.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getCurrentDirectory = () => VIRTUAL_ROOT;
  host.fileExists = (f) => virtual.has(path.normalize(f)) || (!path.normalize(f).startsWith(VIRTUAL_ROOT) && fileExists(f));
  host.readFile = (f) => virtual.get(path.normalize(f)) ?? (path.normalize(f).startsWith(VIRTUAL_ROOT) ? undefined : readFile(f));
  host.directoryExists = (d) => isVirtualDir(path.normalize(d)) || (directoryExists?.(d) ?? true);
  host.getSourceFile = (fileName, languageVersion, onError) => {
    const normal = path.normalize(fileName);
    const content = virtual.get(normal);
    if (content !== undefined) return ts.createSourceFile(fileName, content, languageVersion, true);
    const cached = sourceCache.get(normal);
    if (cached) return cached;
    const parsed = getSourceFile(fileName, languageVersion, onError);
    if (parsed) sourceCache.set(normal, parsed);
    return parsed;
  };

  const program = ts.createProgram({ rootNames: own.map((f) => path.join(VIRTUAL_ROOT, f.path)), options: OPTIONS, host });
  const errors: TypeError[] = [];
  for (const file of own) {
    const source = program.getSourceFile(path.join(VIRTUAL_ROOT, file.path));
    if (!source) continue;
    for (const d of [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]) {
      if (d.category !== ts.DiagnosticCategory.Error) continue;
      if (d.code === CANNOT_FIND_MODULE && kitDependencies.has(missingModule(d))) continue;
      const line = d.start === undefined ? 1 : source.getLineAndCharacterOfPosition(d.start).line + 1;
      errors.push({ path: file.path, line, message: ts.flattenDiagnosticMessageText(d.messageText, " ").slice(0, 320) });
    }
  }
  console.info(`[os/typecheck] ${own.length} files, ${errors.length} errors, ${Date.now() - started} ms`);
  return errors;
}

/** "Cannot find module 'x/y'": the package name, to tell a kit dependency from an invented one. */
function missingModule(d: ts.Diagnostic): string {
  const name = /'([^']+)'/.exec(ts.flattenDiagnosticMessageText(d.messageText, " "))?.[1] ?? "";
  const parts = name.split("/");
  return name.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}
