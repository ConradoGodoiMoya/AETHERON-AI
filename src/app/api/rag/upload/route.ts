import { NextResponse } from "next/server";
import { sanitizeFilename, validateRagFile } from "@/lib/rag/validation";
import { serverEnv } from "@/lib/server/env";
import { chunkText, embeddingsAvailable, indexDocument } from "@/lib/server/rag";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  const auth = await resolveAuth();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  // Reject oversized bodies before buffering them (multipart overhead allowance: 1 MB).
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > (serverEnv.ragMaxMb + 1) * 1024 * 1024) {
    return NextResponse.json({ error: `Arquivo excede o limite de ${serverEnv.ragMaxMb} MB.` }, { status: 413 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const agentId = String(form?.get("agentId") ?? "");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Campo 'file' ausente." }, { status: 400 });
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(agentId)) {
    return NextResponse.json({ error: "agentId inválido." }, { status: 400 });
  }

  const check = validateRagFile(file, serverEnv.ragMaxMb);
  if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 415 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  let text: string;
  try {
    text = await extractText(bytes, check.ext);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Falha na extração." }, { status: 422 });
  }
  if (text.trim().length < 20) {
    return NextResponse.json({ error: "Nenhum texto legível encontrado no arquivo." }, { status: 422 });
  }

  const fileName = sanitizeFilename(file.name);

  if (auth.mode === "local" || !embeddingsAvailable()) {
    return NextResponse.json({
      status: "stored-local",
      fileName,
      chunks: chunkText(text).length,
      note: "Validado e fragmentado. A indexação semântica da Aetheron Neural Mesh está desativada neste ambiente.",
    });
  }

  // Ownership check: the agent must already be saved and belong to the caller.
  const { data: owned } = await auth.supabase
    .from("agents")
    .select("id")
    .eq("id", agentId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (!owned) {
    return NextResponse.json({ error: "Salve o agente antes de enviar arquivos." }, { status: 404 });
  }

  try {
    const { fileId, chunks } = await indexDocument(auth.supabase, {
      agentId,
      fileName,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      text,
    });
    return NextResponse.json({ status: "indexed", fileId, fileName, chunks });
  } catch (err) {
    console.error("[api/rag/upload]", err);
    return NextResponse.json({ error: "Falha ao indexar o documento." }, { status: 502 });
  }
}

/** Content-level checks: the extension and MIME were validated, now verify the bytes agree. */
async function extractText(bytes: Uint8Array, ext: string): Promise<string> {
  if (ext === ".pdf") {
    const magic = new TextDecoder().decode(bytes.slice(0, 5));
    if (magic !== "%PDF-") throw new Error("Arquivo não é um PDF válido.");
    const { extractText: extractPdf, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractPdf(pdf, { mergePages: true });
    return Array.isArray(text) ? text.join("\n") : text;
  }

  if (bytes.includes(0)) throw new Error("Arquivo binário detectado em formato de texto.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (ext === ".json") {
    try {
      JSON.parse(text);
    } catch {
      throw new Error("JSON malformado.");
    }
  }
  return text;
}
