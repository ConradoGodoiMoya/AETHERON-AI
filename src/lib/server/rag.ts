import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getOpenAI } from "./clients";
import { hasOpenAI } from "./env";

export const EMBEDDING_MODEL = "text-embedding-3-small"; // 1536 dims — matches the pgvector column

export function chunkText(text: string, size = 1000, overlap = 200): string[] {
  const clean = text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const chunks: string[] = [];
  for (let start = 0; start < clean.length; start += size - overlap) {
    const piece = clean.slice(start, start + size).trim();
    if (piece) chunks.push(piece);
    if (start + size >= clean.length) break;
  }
  return chunks;
}

export async function embed(texts: string[]): Promise<number[][]> {
  const res = await getOpenAI().embeddings.create({ model: EMBEDDING_MODEL, input: texts });
  return res.data.map((d) => d.embedding);
}

export const embeddingsAvailable = hasOpenAI;

/**
 * Stores a document and its vectors. `db` is the caller's RLS-bound client, so
 * inserts only succeed for agents the user owns.
 */
export async function indexDocument(
  db: SupabaseClient,
  params: { agentId: string; fileName: string; mimeType: string; size: number; text: string },
): Promise<{ fileId: string; chunks: number }> {
  const chunks = chunkText(params.text);

  const { data: file, error: fileErr } = await db
    .from("agent_knowledge_files")
    .insert({
      agent_id: params.agentId,
      file_name: params.fileName,
      mime_type: params.mimeType,
      size_bytes: params.size,
      status: "processing",
    })
    .select("id")
    .single();
  if (fileErr || !file) throw new Error(fileErr?.message ?? "Falha ao registrar arquivo.");

  try {
    // Embed in batches to stay well under provider request limits.
    for (let i = 0; i < chunks.length; i += 64) {
      const batch = chunks.slice(i, i + 64);
      const vectors = await embed(batch);
      const { error } = await db.from("agent_knowledge_embeddings").insert(
        batch.map((content, j) => ({
          file_id: file.id,
          agent_id: params.agentId,
          chunk_index: i + j,
          content,
          embedding: vectors[j],
        })),
      );
      if (error) throw new Error(error.message);
    }
    await db.from("agent_knowledge_files").update({ status: "indexed", chunk_count: chunks.length }).eq("id", file.id);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.from("agent_knowledge_files").update({ status: "failed", error: message }).eq("id", file.id);
    throw err;
  }

  return { fileId: file.id, chunks: chunks.length };
}

export async function searchKnowledge(db: SupabaseClient, agentId: string, query: string, k = 5) {
  const [vector] = await embed([query]);
  const { data, error } = await db.rpc("match_agent_knowledge", {
    query_embedding: vector,
    match_agent_id: agentId,
    match_count: k,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as { content: string; file_name: string; similarity: number }[];
}
