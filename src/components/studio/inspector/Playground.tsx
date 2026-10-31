"use client";

import { useRef, useState } from "react";
import { Eraser, ScanSearch, Square, TestTube2 } from "lucide-react";
import { ChatComposer, ChatThread } from "@/components/ui/ChatThread";
import type { AgentStreamEvent } from "@/lib/agent/types";
import { saveCurrentAgent } from "@/lib/studio-actions";
import { postSSE } from "@/lib/sse-client";
import { useStudio } from "@/lib/store/studio";

export function Playground({ onInspect }: { onInspect: () => void }) {
  const messages = useStudio((s) => s.playground);
  const agentName = useStudio((s) => s.config.identity.name);
  const resetPlayground = useStudio((s) => s.resetPlayground);
  const [pending, setPending] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  async function send(text: string) {
    const store = useStudio.getState();
    const history = store.playground.map(({ role, content }) => ({ role, content }));
    store.pushPlayground({ role: "user", content: text });
    store.setCoreStatus("thinking");
    store.pushLog({ kind: "system", title: "Execução iniciada", detail: text });
    setPending(true);

    const abort = new AbortController();
    abortRef.current = abort;
    let replyId: string | null = null;
    let thoughtId: string | null = null;

    try {
      // Authenticated runs read the agent from the database, so persist pending edits first.
      if (store.auth.mode === "authenticated" && store.dirty) await saveCurrentAgent();

      const { config, sessionId, auth } = useStudio.getState();
      await postSSE<AgentStreamEvent>(
        "/api/agent/run",
        {
          agentId: config.agentId,
          sessionId,
          message: text,
          ...(auth.mode === "authenticated" ? {} : { draft: config, history }),
        },
        (event) => {
          const s = useStudio.getState();
          switch (event.type) {
            case "session":
              if (event.sessionId) s.setSessionId(event.sessionId);
              break;
            case "route":
              s.pushLog({ kind: "system", title: `Roteamento → ${event.tier.toUpperCase()}`, detail: `Engine ${event.engine} · ${event.reason}` });
              break;
            case "status":
              s.setCoreStatus(event.status);
              break;
            case "thought_start":
              thoughtId = s.pushLog({ kind: "thought", title: "Raciocínio", detail: "" });
              break;
            case "thought_delta":
              if (thoughtId) s.appendLogDetail(thoughtId, event.text);
              break;
            case "text_delta":
              replyId ??= s.pushPlayground({ role: "assistant", content: "" });
              s.appendPlayground(replyId, event.text);
              break;
            case "trace":
              s.pushLog(event.entry);
              break;
            case "done":
              if (replyId) s.setPlaygroundContent(replyId, event.reply || "(sem resposta)");
              else s.pushPlayground({ role: "assistant", content: event.reply || "(sem resposta)" });
              break;
            case "error":
              throw new Error(event.message);
          }
        },
        {
          signal: abort.signal,
          onRetry: (attempt, delay, reason) =>
            useStudio.getState().pushLog({ kind: "system", title: `Reconectando (tentativa ${attempt + 1})`, detail: `${reason} · nova tentativa em ${Math.round(delay)} ms` }),
        },
      );
      useStudio.getState().setCoreStatus("idle");
    } catch (err) {
      const s = useStudio.getState();
      if (abort.signal.aborted) {
        s.pushLog({ kind: "system", title: "Execução interrompida pelo usuário" });
        s.setCoreStatus("idle");
      } else {
        const message = err instanceof Error ? err.message : "Falha na execução.";
        s.pushLog({ kind: "error", title: "Execução falhou", detail: message });
        s.pushPlayground({ role: "assistant", content: `⚠ ${message}` });
        s.setCoreStatus("error");
        setTimeout(() => useStudio.getState().setCoreStatus("idle"), 2500);
      }
    } finally {
      abortRef.current = null;
      setPending(false);
    }
  }

  return (
    <>
      <div className="flex items-center justify-end gap-1.5 px-3 pt-2">
        {pending && (
          <button type="button" className="btn-ghost" onClick={() => abortRef.current?.abort()}>
            <Square className="h-3.5 w-3.5" /> Parar
          </button>
        )}
        <button type="button" className="btn-ghost" onClick={onInspect}>
          <ScanSearch className="h-3.5 w-3.5" /> Inspecionar
        </button>
        <button type="button" className="btn-ghost" onClick={resetPlayground} disabled={pending}>
          <Eraser className="h-3.5 w-3.5" /> Nova sessão
        </button>
      </div>
      <ChatThread
        messages={messages}
        pending={pending && messages[messages.length - 1]?.role === "user"}
        pendingLabel="Processando via Engine Aetheron Core…"
        assistantName={agentName}
        emptyState={
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <TestTube2 className="h-6 w-6 text-aether-400/70" />
            <p className="text-sm text-zinc-400">Teste o agente configurado em tempo real.</p>
            <p className="font-mono text-[11px] text-zinc-600">Ex.: &quot;Quanto é (1250 * 3.5) / 7?&quot;</p>
          </div>
        }
      />
      <ChatComposer onSend={(t) => void send(t)} disabled={pending} placeholder={`Converse com ${agentName}…`} />
    </>
  );
}
