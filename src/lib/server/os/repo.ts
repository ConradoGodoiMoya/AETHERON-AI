import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OsBlueprint, OsChatMessage, OsFile, OsProjectSummary } from "@/lib/os/types";

/** All queries run with the caller's RLS-bound client: users only reach their own projects. */

export async function createProject(db: SupabaseClient, name: string, description: string): Promise<string> {
  const { data, error } = await db
    .from("os_projects")
    .insert({ name: name.slice(0, 80) || "Novo projeto", description, status: "generating" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Falha ao criar projeto.");
  return data.id as string;
}

export async function getProject(db: SupabaseClient, projectId: string) {
  const { data, error } = await db
    .from("os_projects")
    .select("id, name, description, blueprint, status, revision")
    .eq("id", projectId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as { id: string; name: string; description: string; blueprint: OsBlueprint | Record<string, never>; status: string; revision: number } | null;
}

export async function listProjects(db: SupabaseClient): Promise<OsProjectSummary[]> {
  const { data, error } = await db
    .from("os_projects")
    .select("id, name, status, updated_at")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map((p) => ({ id: p.id as string, name: p.name as string, status: p.status as string, updatedAt: p.updated_at as string }));
}

export async function loadFiles(db: SupabaseClient, projectId: string): Promise<OsFile[]> {
  const { data, error } = await db.from("os_project_files").select("path, language, content").eq("project_id", projectId).order("path");
  if (error) throw new Error(error.message);
  return (data ?? []) as OsFile[];
}

export async function loadMessages(db: SupabaseClient, projectId: string, limit = 50): Promise<OsChatMessage[]> {
  const { data, error } = await db
    .from("os_messages")
    .select("id, role, content, changed_paths")
    .eq("project_id", projectId)
    .in("role", ["user", "assistant"])
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((m) => ({
    id: m.id as string,
    role: m.role as "user" | "assistant",
    content: m.content as string,
    changedPaths: (m.changed_paths as string[]) ?? [],
  }));
}

export async function insertOsMessage(
  db: SupabaseClient,
  row: { project_id: string; role: "user" | "assistant"; content: string; thought_process?: unknown; changed_paths?: string[] },
) {
  const { error } = await db.from("os_messages").insert(row);
  if (error) throw new Error(error.message);
}

/** Applies one generation round: upserts written files, deletes removed ones, bumps the revision. */
export async function commitGeneration(
  db: SupabaseClient,
  projectId: string,
  changes: { written: OsFile[]; deleted: string[]; blueprint: OsBlueprint | null; status: "ready" | "error" | "generating" },
) {
  const project = await getProject(db, projectId);
  const revision = (project?.revision ?? 0) + 1;

  if (changes.written.length > 0) {
    const { error } = await db.from("os_project_files").upsert(
      changes.written.map((f) => ({ project_id: projectId, path: f.path, language: f.language, content: f.content, revision })),
      { onConflict: "project_id,path" },
    );
    if (error) throw new Error(error.message);
  }
  if (changes.deleted.length > 0) {
    const { error } = await db.from("os_project_files").delete().eq("project_id", projectId).in("path", changes.deleted);
    if (error) throw new Error(error.message);
  }

  const update: Record<string, unknown> = { revision, status: changes.status };
  if (changes.blueprint) {
    update.blueprint = changes.blueprint;
    update.name = changes.blueprint.name.slice(0, 80);
    update.description = changes.blueprint.description;
  }
  const { error } = await db.from("os_projects").update(update).eq("id", projectId);
  if (error) throw new Error(error.message);
  return revision;
}

export async function recordDeployment(
  db: SupabaseClient,
  row: { project_id: string; external_id: string | null; url: string | null; status: "queued" | "building" | "ready" | "error"; revision: number },
) {
  const { error } = await db.from("os_deployments").insert({ ...row, provider: "vercel" });
  if (error) throw new Error(error.message);
}
