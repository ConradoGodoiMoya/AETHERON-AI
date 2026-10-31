"use client";

import { useEffect, useState } from "react";
import { ExternalLink, FolderOpen, Loader2, Plus, Rocket } from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { StatusPill } from "@/components/studio/StatusPill";
import type { OsProjectSummary } from "@/lib/os/types";
import { deployProject, fetchProjects, openProject } from "@/lib/os-actions";
import { useOs, useOsApi } from "@/lib/store/os";
import { OsChat } from "./OsChat";
import { OsFiles } from "./OsFiles";
import { OsPreview } from "./OsPreview";

export function OsShell() {
  const store = useOsApi();
  const status = useOs((s) => s.status);
  const auth = useOs((s) => s.auth);
  const projectId = useOs((s) => s.projectId);
  const canDeploy = useOs((s) => s.canDeploy);
  const generating = useOs((s) => s.generating);
  const hasFiles = useOs((s) => Object.keys(s.files).length > 0);
  const deployUrl = useOs((s) => s.deployUrl);
  const reset = useOs((s) => s.reset);
  const [projects, setProjects] = useState<OsProjectSummary[]>([]);
  const [deploying, setDeploying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetchProjects(store).then(setProjects).catch(() => store.getState().setAuth({ mode: "local" }, false));
  }, [store]);

  // Refresh the project list once a new project gets its id.
  useEffect(() => {
    if (projectId && auth.mode === "authenticated" && !generating) fetchProjects(store).then(setProjects).catch(() => {});
  }, [store, projectId, generating, auth.mode]);

  async function publish() {
    setDeploying(true);
    setNotice(null);
    try {
      const { note } = await deployProject(store);
      setNotice(note);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Falha no deploy.");
    } finally {
      setDeploying(false);
    }
  }

  const authed = auth.mode === "authenticated";
  const publishHint = !authed
    ? "Faça login (Supabase) para publicar"
    : !canDeploy
      ? "Defina VERCEL_TOKEN no servidor para publicar"
      : !projectId || !hasFiles
        ? "Gere um projeto primeiro"
        : "Publicar na Vercel";

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <AppHeader
        account={authed ? auth.email : auth.mode === "local" ? null : undefined}
        actions={
          <>
            <StatusPill status={status} />
            {authed && (
              <label className="relative flex items-center">
                <FolderOpen className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-zinc-500" />
                <select
                  aria-label="Meus projetos"
                  className="field h-8 w-44 py-0 pl-7 text-xs"
                  value={projects.some((p) => p.id === projectId) ? (projectId ?? "") : ""}
                  disabled={generating}
                  onChange={(e) => e.target.value && void openProject(store, e.target.value).catch((err: Error) => setNotice(err.message))}
                >
                  <option value="">Meus projetos…</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" className="btn-ghost" onClick={reset} disabled={generating} title="Novo projeto">
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Novo</span>
            </button>
            {deployUrl && (
              <a href={deployUrl} target="_blank" rel="noreferrer" className="btn-ghost text-emerald-300">
                <ExternalLink className="h-3.5 w-3.5" /> App publicado
              </a>
            )}
            <button
              type="button"
              className="btn-primary h-8 px-3 text-xs"
              onClick={() => void publish()}
              disabled={!authed || !canDeploy || !projectId || !hasFiles || generating || deploying}
              title={publishHint}
            >
              {deploying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
              Publicar
            </button>
          </>
        }
      />
      {notice && (
        <div className="border-b border-rim/70 bg-aether-500/10 px-4 py-1.5 text-xs text-aether-200">
          {notice}
          <button type="button" className="ml-3 text-zinc-500 hover:text-zinc-200" onClick={() => setNotice(null)}>
            fechar
          </button>
        </div>
      )}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[minmax(280px,0.9fr)_minmax(0,1fr)_minmax(0,1.3fr)] lg:overflow-hidden">
        <OsChat />
        <OsFiles />
        <OsPreview />
      </main>
    </div>
  );
}
