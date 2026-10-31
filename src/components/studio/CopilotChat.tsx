"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Panel } from "@/components/ui/Panel";
import { ChatComposer, ChatThread } from "@/components/ui/ChatThread";
import type { CopilotResponse } from "@/lib/agent/types";
import { useStudio } from "@/lib/store/studio";
import { postJson } from "@/lib/utils";

const SUGGESTIONS = [
  "Crie um agente de suporte ao cliente com tom formal que cite as fontes",
  "Ative a calculadora e o relógio do sistema",
  "Adicione memória de longo prazo e proíba falar de política",
];

export function CopilotChat() {
  const messages = useStudio((s) => s.copilot);
  const pushCopilot = useStudio((s) => s.pushCopilot);
  const applyPatch = useStudio((s) => s.applyPatch);
  const pushLog = useStudio((s) => s.pushLog);
  const [pending, setPending] = useState(false);

  async function send(text: string) {
    pushCopilot({ role: "user", content: text });
    setPending(true);
    try {
      const { config, copilot } = useStudio.getState();
      const history = copilot.filter((m) => m.id !== "welcome").map(({ role, content }) => ({ role, content }));
      const res = await postJson<CopilotResponse>("/api/copilot", { config, messages: history });
      if (res.patch) {
        applyPatch(res.patch);
        pushLog({ kind: "system", title: "Co-piloto aplicou alterações", detail: JSON.stringify(res.patch, null, 2) });
      }
      pushCopilot({ role: "assistant", content: res.reply });
    } catch (err) {
      pushCopilot({ role: "assistant", content: `⚠ ${err instanceof Error ? err.message : "Falha no co-piloto."}` });
    } finally {
      setPending(false);
    }
  }

  return (
    <Panel title="Co-piloto Construtor" icon={Sparkles} className="min-h-[520px] lg:h-full lg:min-h-0">
      <ChatThread messages={messages} pending={pending} pendingLabel="Reconfigurando agente…" assistantName="Co-piloto" />
      {messages.length <= 2 && (
        <div className="flex flex-wrap gap-1.5 px-4 pb-1">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="btn-ghost text-left" disabled={pending} onClick={() => void send(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <ChatComposer onSend={(t) => void send(t)} disabled={pending} placeholder="Descreva o que o agente deve fazer…" />
    </Panel>
  );
}
