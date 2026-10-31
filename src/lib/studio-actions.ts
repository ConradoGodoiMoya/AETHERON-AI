"use client";

import type { AgentConfig, AgentSummary } from "@/lib/agent/types";
import { useStudio } from "@/lib/store/studio";

async function json<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

/** Saves the studio config to Supabase (PUT /api/agents). */
export async function saveCurrentAgent(): Promise<void> {
  const { config, markSaved, pushLog } = useStudio.getState();
  await json(await fetch("/api/agents", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  }));
  markSaved();
  pushLog({ kind: "system", title: `Agente "${config.identity.name}" salvo` });
}

/** Detects local vs authenticated mode and lists the caller's agents. */
export async function fetchAgents(): Promise<AgentSummary[]> {
  const data = await json<{ mode: "local" | "authenticated"; email?: string; agents: AgentSummary[] }>(await fetch("/api/agents"));
  useStudio.getState().setAuth(data.mode === "authenticated" ? { mode: "authenticated", email: data.email ?? "" } : { mode: "local" });
  return data.agents;
}

export async function openAgent(id: string): Promise<void> {
  const config = await json<AgentConfig>(await fetch(`/api/agents/${id}`));
  useStudio.getState().loadConfig(config);
}
