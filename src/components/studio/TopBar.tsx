"use client";

import { useEffect, useState } from "react";
import { Check, FolderOpen, Loader2, RotateCcw, Save } from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import type { AgentSummary } from "@/lib/agent/types";
import { fetchAgents, openAgent, saveCurrentAgent } from "@/lib/studio-actions";
import { useStudio } from "@/lib/store/studio";
import { StatusPill } from "./StatusPill";

export function TopBar() {
  const status = useStudio((s) => s.coreStatus);
  const auth = useStudio((s) => s.auth);
  const dirty = useStudio((s) => s.dirty);
  const agentId = useStudio((s) => s.config.agentId);
  const resetAgent = useStudio((s) => s.resetAgent);
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchAgents().then(setAgents).catch(() => useStudio.getState().setAuth({ mode: "local" }));
  }, []);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await saveCurrentAgent();
      setAgents(await fetchAgents());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao salvar");
    } finally {
      setSaving(false);
    }
  }

  const authed = auth.mode === "authenticated";

  return (
    <AppHeader
      account={auth.mode === "authenticated" ? auth.email : auth.mode === "local" ? null : undefined}
      actions={
        <>
          <StatusPill status={status} />
          {authed && (
            <label className="relative flex items-center">
              <FolderOpen className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-zinc-500" />
              <select
                aria-label="Meus agentes"
                className="field h-8 w-40 py-0 pl-7 text-xs"
                value={agents.some((a) => a.id === agentId) ? agentId : ""}
                onChange={(e) => e.target.value && void openAgent(e.target.value).catch((err: Error) => setError(err.message))}
              >
                <option value="">Meus agentes…</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </label>
          )}
          {authed && (
            <button type="button" className="btn-primary h-8 px-2.5 text-xs" onClick={() => void save()} disabled={saving || !dirty}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : dirty ? <Save className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
              {dirty ? "Salvar" : "Salvo"}
            </button>
          )}
          {error && <span className="max-w-[200px] truncate text-[11px] text-signal-err" title={error}>{error}</span>}
          <button type="button" onClick={resetAgent} className="btn-ghost" title="Novo agente">
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Novo</span>
          </button>
        </>
      }
    />
  );
}
