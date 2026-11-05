"use client";

import type { OsBlueprint, OsChatMessage, OsFile, OsProjectSummary, OsStreamEvent } from "@/lib/os/types";
import { HttpError, postSSE } from "@/lib/sse-client";
import { useCredits } from "@/lib/store/credits";
import type { OsStore } from "@/lib/store/os";

const MAX_BUILD_PARTS = 8;

// One in-flight generation per workspace store.
const controllers = new WeakMap<OsStore, AbortController>();

/** Runs one co-construction round (new build, change request or auto-fix) and applies the stream to the store. */
export async function runGeneration(store: OsStore, prompt: string, errors: string[] = []): Promise<void> {
  const s = store.getState();
  if (s.generating) return;

  // Known empty balance: open the upgrade modal instead of starting (the server enforces it too).
  const credits = useCredits.getState();
  if (credits.balance && credits.balance.remaining <= 0) {
    credits.openUpgrade("Seus créditos acabaram");
    return;
  }

  const history = s.messages.map(({ role, content }) => ({ role, content }));
  s.pushMessage({ role: "user", content: errors.length > 0 ? `${prompt}\n\n${errors.map((e) => `• ${e}`).join("\n")}` : prompt });
  const replyId = s.pushMessage({ role: "assistant", content: "" });
  s.setGenerating(true);
  s.setStatus("thinking");
  if (errors.length > 0) s.clearIssues();

  const controller = new AbortController();
  controllers.set(store, controller);
  try {
    // A long build arrives in parts (each request stops before the hosting time limit): keep going
    // until the server says it finished. The user sees one continuous generation.
    let continueBuild = false;
    for (let part = 0; part < MAX_BUILD_PARTS; part++) {
      let partial = false;
      const current = store.getState();
      await postSSE<OsStreamEvent>(
        "/api/os/generate",
        {
          projectId: current.projectId,
          prompt,
          errors,
          workspace: current.workspace,
          continueBuild,
          screens: current.blueprint?.screens,
          // Ignored by the server when authenticated (it reads from the database).
          ...(current.auth.mode === "authenticated" ? {} : { files: Object.values(current.files), history }),
        },
        (event) => {
          const os = store.getState();
          switch (event.type) {
            case "project":
              if (event.projectId) os.setProjectId(event.projectId);
              break;
            case "status":
              os.setStatus(event.status);
              break;
            case "thought_start":
              os.appendThought("\n");
              break;
            case "thought_delta":
              os.appendThought(event.text);
              break;
            case "text_delta":
              os.appendMessage(replyId, event.text);
              break;
            case "blueprint":
              os.setBlueprint(event.blueprint);
              break;
            case "file_start":
              os.setWriting(event.path);
              break;
            case "file":
              os.writeFile(event.file);
              os.setWriting(null);
              break;
            case "file_delete":
              os.deleteFile(event.path);
              break;
            case "heal":
              os.pushIssue({
                level: "warn",
                message: event.accepted
                  ? `[auto-correção] ${event.path} aceito após ${event.attempt} tentativas, ainda com avisos:\n${event.diagnostics}`
                  : `[auto-correção] ${event.path} reprovado na validação (tentativa ${event.attempt}) — reescrevendo:\n${event.diagnostics}`,
              });
              break;
            case "audit":
              os.setAudit(event.items);
              break;
            case "credits":
              useCredits.getState().setBalance({ plan: event.plan, remaining: event.remaining, monthly: event.monthly });
              break;
            case "done":
              partial = event.partial === true;
              os.patchMessage(replyId, { content: event.summary || "Concluído.", changedPaths: event.changedPaths });
              break;
            case "error":
              throw new Error(event.message);
          }
        },
        controller.signal,
      );
      if (!partial) break;
      continueBuild = true;
    }
    store.getState().setStatus("idle");
  } catch (err) {
    const os = store.getState();
    const aborted = controller.signal.aborted;
    if (err instanceof HttpError && err.code === "no_credits") {
      // Server-side gate: refresh the counter and offer the upgrade.
      void useCredits.getState().refresh();
      useCredits.getState().openUpgrade("Seus créditos acabaram");
    }
    os.patchMessage(replyId, { content: aborted ? "Geração interrompida." : `⚠ ${err instanceof Error ? err.message : "Falha na geração."}` });
    os.setStatus(aborted ? "idle" : "error");
    if (!aborted) setTimeout(() => store.getState().setStatus("idle"), 2500);
  } finally {
    controllers.delete(store);
    const os = store.getState();
    os.setGenerating(false);
    os.setWriting(null);
  }
}

export function stopGeneration(store: OsStore) {
  controllers.get(store)?.abort();
}

async function json<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export async function fetchProjects(store: OsStore): Promise<OsProjectSummary[]> {
  const data = await json<{ mode: "local" | "authenticated"; email?: string; projects: OsProjectSummary[]; canDeploy: boolean }>(
    await fetch("/api/os/projects"),
  );
  store.getState().setAuth(data.mode === "authenticated" ? { mode: "authenticated", email: data.email ?? "" } : { mode: "local" }, data.canDeploy);
  return data.projects;
}

export async function openProject(store: OsStore, id: string): Promise<void> {
  const data = await json<{ project: { id: string; blueprint: OsBlueprint | Record<string, never> }; files: OsFile[]; messages: OsChatMessage[] }>(
    await fetch(`/api/os/projects/${id}`),
  );
  const blueprint = "name" in data.project.blueprint ? (data.project.blueprint as OsBlueprint) : null;
  store.getState().loadProject({ projectId: data.project.id, blueprint, files: data.files, messages: data.messages });
}

export async function deployProject(store: OsStore): Promise<{ url: string; note: string }> {
  const { projectId } = store.getState();
  const data = await json<{ url: string; note: string }>(
    await fetch("/api/os/deploy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId }),
    }),
  );
  store.getState().setDeployUrl(data.url);
  return data;
}
