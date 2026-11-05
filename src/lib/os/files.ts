import { z } from "zod";

export const OS_LIMITS = {
  maxFiles: 120,
  maxFileBytes: 200_000,
  maxPathLength: 160,
};

/** Relative POSIX path, no traversal, no hidden env files. Shared by client and server. */
export const osPathSchema = z
  .string()
  .min(1)
  .max(OS_LIMITS.maxPathLength)
  .regex(/^(?!\/)(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9_\-./()[\]@]+$/, "Caminho inválido")
  .refine((p) => !/(^|\/)\.env(?!\.example$)/.test(p), "Arquivos .env não podem ser gerados (use .env.example)");

export const osFileSchema = z.object({
  path: osPathSchema,
  language: z.string().max(32),
  content: z.string().max(OS_LIMITS.maxFileBytes),
});

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  json: "json",
  sql: "sql",
  css: "css",
  html: "html",
  md: "markdown",
  mjs: "javascript",
  cpp: "cpp",
  h: "cpp",
  hpp: "cpp",
  ini: "ini",
  py: "python",
  xml: "xml",
  yaml: "yaml",
  cfg: "ini",
  prisma: "prisma",
};

export function languageFor(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return LANGUAGE_BY_EXT[ext] ?? "plaintext";
}

export interface FileTreeNode {
  name: string;
  path: string;
  children?: FileTreeNode[];
}

/** Builds a sorted folder tree (folders first) from flat paths. */
export function buildTree(paths: string[]): FileTreeNode[] {
  const root: FileTreeNode = { name: "", path: "", children: [] };
  for (const path of [...paths].sort()) {
    let node = root;
    path.split("/").forEach((part, i, parts) => {
      const isFile = i === parts.length - 1;
      const childPath = parts.slice(0, i + 1).join("/");
      node.children ??= [];
      let child = node.children.find((c) => c.name === part && Boolean(c.children) === !isFile);
      if (!child) {
        child = isFile ? { name: part, path: childPath } : { name: part, path: childPath, children: [] };
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (nodes: FileTreeNode[]): FileTreeNode[] =>
    nodes
      .sort((a, b) => (a.children ? 0 : 1) - (b.children ? 0 : 1) || a.name.localeCompare(b.name))
      .map((n) => (n.children ? { ...n, children: sort(n.children) } : n));
  return sort(root.children ?? []);
}
