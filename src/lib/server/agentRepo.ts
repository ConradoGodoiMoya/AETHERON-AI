import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_TOOLS, normalizeModel } from "@/lib/agent/defaults";
import type { AgentConfig, AgentSummary, KnowledgeFile, ToolId } from "@/lib/agent/types";

/** Columns of `agents.settings` — everything in AgentConfig that has no dedicated column. */
interface AgentSettings {
  role: string;
  tone: string;
  routing: AgentConfig["identity"]["routing"];
  topP: number;
  memory: AgentConfig["memory"];
  safety: AgentConfig["safety"];
}

interface AgentRow {
  id: string;
  name: string;
  description: string;
  system_instructions: string;
  temperature: number | string;
  model_provider: string;
  model_name: string;
  settings: Partial<AgentSettings>;
  is_public: boolean;
  agent_tools: { tool_key: string; enabled: boolean }[];
  agent_knowledge_files: { id: string; file_name: string; mime_type: string; size_bytes: number; status: string; chunk_count: number; error: string | null }[];
}

const FILE_STATUS: Record<string, KnowledgeFile["status"]> = {
  processing: "uploading",
  indexed: "indexed",
  failed: "error",
};

/** Loads an agent visible to the caller (own or public) — RLS decides visibility. */
export async function loadAgentConfig(db: SupabaseClient, agentId: string): Promise<AgentConfig | null> {
  const { data, error } = await db
    .from("agents")
    .select(
      "id, name, description, system_instructions, temperature, model_provider, model_name, settings, is_public, agent_tools(tool_key, enabled), agent_knowledge_files(id, file_name, mime_type, size_bytes, status, chunk_count, error)",
    )
    .eq("id", agentId)
    .maybeSingle<AgentRow>();
  if (error) throw new Error(error.message);
  if (!data) return null;

  const defaults = { memory: { mode: "buffer" as const, windowSize: 12 }, safety: { blockPII: true, requireCitations: false, forbiddenTopics: [], maxOutputTokens: 16000 } };
  const enabled = new Map(data.agent_tools.map((t) => [t.tool_key, t.enabled]));

  return {
    agentId: data.id,
    identity: {
      name: data.name,
      description: data.description,
      role: data.settings.role ?? "",
      tone: data.settings.tone ?? "",
      provider: "aetheron",
      model: normalizeModel(data.model_name), // agents saved before the OpenAI migration
      temperature: Number(data.temperature),
      topP: data.settings.topP ?? 1,
      routing: data.settings.routing ?? "auto",
    },
    instructions: data.system_instructions,
    isPublic: data.is_public,
    memory: { ...defaults.memory, ...data.settings.memory },
    safety: { ...defaults.safety, ...data.settings.safety },
    tools: DEFAULT_TOOLS.map((t) => ({ ...t, enabled: enabled.get(t.id) ?? false })),
    knowledge: data.agent_knowledge_files.map((f) => ({
      id: f.id,
      name: f.file_name,
      size: f.size_bytes,
      type: f.mime_type,
      status: FILE_STATUS[f.status] ?? "error",
      chunks: f.chunk_count,
      error: f.error ?? undefined,
    })),
  };
}

/** Insert-or-update; RLS rejects writes to agents the caller does not own. */
export async function saveAgentConfig(db: SupabaseClient, userId: string, config: AgentConfig): Promise<void> {
  const settings: AgentSettings = {
    role: config.identity.role,
    tone: config.identity.tone,
    routing: config.identity.routing,
    topP: config.identity.topP ?? 1,
    memory: config.memory,
    safety: config.safety,
  };

  const { error } = await db.from("agents").upsert({
    id: config.agentId,
    user_id: userId,
    name: config.identity.name,
    description: config.identity.description,
    system_instructions: config.instructions,
    temperature: config.identity.temperature,
    model_provider: "openai", // storage-only; the browser sees the public engine id
    model_name: config.identity.model,
    settings,
    is_public: config.isPublic,
  });
  if (error) throw new Error(error.message);

  const { error: toolErr } = await db.from("agent_tools").upsert(
    config.tools.map((t) => ({ agent_id: config.agentId, tool_key: t.id satisfies ToolId, enabled: t.enabled })),
    { onConflict: "agent_id,tool_key" },
  );
  if (toolErr) throw new Error(toolErr.message);
}

export async function listAgents(db: SupabaseClient, userId: string): Promise<AgentSummary[]> {
  const { data, error } = await db
    .from("agents")
    .select("id, name, updated_at")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map((a) => ({ id: a.id as string, name: a.name as string, updatedAt: a.updated_at as string }));
}

// ── Sessions & messages ─────────────────────────────────────────────

export async function ensureSession(db: SupabaseClient, agentId: string, sessionId: string | null | undefined, title: string) {
  if (sessionId) {
    const { data } = await db.from("agent_sessions").select("id").eq("id", sessionId).eq("agent_id", agentId).maybeSingle();
    if (data) return data.id as string;
  }
  const { data, error } = await db
    .from("agent_sessions")
    .insert({ agent_id: agentId, title: title.slice(0, 80) })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Falha ao criar sessão.");
  return data.id as string;
}

export async function loadHistory(db: SupabaseClient, sessionId: string, limit: number) {
  const { data, error } = await db
    .from("agent_messages")
    .select("role, content")
    .eq("session_id", sessionId)
    .in("role", ["user", "assistant"])
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).reverse() as { role: "user" | "assistant"; content: string }[];
}

export async function insertMessage(
  db: SupabaseClient,
  row: { session_id: string; parent_id?: string | null; role: "user" | "assistant"; content: string; thought_process?: unknown; usage?: unknown },
): Promise<string> {
  const { data, error } = await db.from("agent_messages").insert(row).select("id").single();
  if (error || !data) throw new Error(error?.message ?? "Falha ao salvar mensagem.");
  return data.id as string;
}
