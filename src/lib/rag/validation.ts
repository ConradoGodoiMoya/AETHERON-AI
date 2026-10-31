/**
 * RAG upload validation, shared by the browser (fast feedback) and the
 * /api/rag/upload route (authoritative enforcement — never trust the client).
 */

export const RAG_ALLOWED: Record<string, string[]> = {
  ".pdf": ["application/pdf"],
  ".txt": ["text/plain"],
  ".md": ["text/markdown", "text/x-markdown", "text/plain"],
  ".csv": ["text/csv", "application/vnd.ms-excel", "text/plain"],
  ".json": ["application/json", "text/plain"],
};

export const RAG_ACCEPT_ATTR = Object.keys(RAG_ALLOWED).join(",");

export const RAG_DEFAULT_MAX_MB = 10;

export type RagValidation = { ok: true; ext: string } | { ok: false; reason: string };

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx === -1 ? "" : filename.slice(idx).toLowerCase();
}

export function validateRagFile(
  file: { name: string; size: number; type: string },
  maxMb: number = RAG_DEFAULT_MAX_MB,
): RagValidation {
  if (!file.name || file.name.length > 255) {
    return { ok: false, reason: "Nome de arquivo inválido." };
  }
  const ext = getExtension(file.name);
  const allowedMimes = RAG_ALLOWED[ext];
  if (!allowedMimes) {
    return { ok: false, reason: `Formato ${ext || "desconhecido"} não suportado. Use: ${RAG_ACCEPT_ATTR}` };
  }
  // Some browsers send an empty MIME for .md/.csv — only reject an explicit mismatch.
  if (file.type && !allowedMimes.includes(file.type)) {
    return { ok: false, reason: `Tipo MIME ${file.type} não corresponde à extensão ${ext}.` };
  }
  if (file.size === 0) {
    return { ok: false, reason: "Arquivo vazio." };
  }
  if (file.size > maxMb * 1024 * 1024) {
    return { ok: false, reason: `Arquivo excede o limite de ${maxMb} MB.` };
  }
  return { ok: true, ext };
}

export function sanitizeFilename(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[^\w.\-]+/g, "_")
    .replace(/_{2,}/g, "_")
    .slice(0, 120);
}
