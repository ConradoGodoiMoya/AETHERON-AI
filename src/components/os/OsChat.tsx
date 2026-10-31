"use client";

import dynamic from "next/dynamic";
import { Boxes, Square, Wand2, type LucideIcon } from "lucide-react";
import { ChatComposer, ChatThread } from "@/components/ui/ChatThread";
import { Panel } from "@/components/ui/Panel";
import { STATUS_META } from "@/components/studio/StatusPill";
import { runGeneration, stopGeneration } from "@/lib/os-actions";
import { useOs, useOsApi } from "@/lib/store/os";
import { cn } from "@/lib/utils";

const AetheronCore = dynamic(() => import("@/components/core/AetheronCore"), { ssr: false });

const SAAS_IDEAS = [
  "Quero um sistema de gestão para academia com alunos, planos e check-ins",
  "Um CRM para imobiliária com imóveis, leads e visitas agendadas",
  "Agenda online para clínica com pacientes, médicos e consultas",
];

export function OsChat({
  title = "Co-construção",
  ideas = SAAS_IDEAS,
  intro = "Descreva o SaaS que você quer. Eu crio banco, API, autenticação e interface.",
  placeholder = "Quero um sistema de…",
  icon: Icon = Wand2,
}: {
  title?: string;
  ideas?: string[];
  intro?: string;
  placeholder?: string;
  icon?: LucideIcon;
}) {
  const store = useOsApi();
  const messages = useOs((s) => s.messages);
  const generating = useOs((s) => s.generating);
  const status = useOs((s) => s.status);
  const blueprint = useOs((s) => s.blueprint);
  const thoughts = useOs((s) => s.thoughts);
  const writingPath = useOs((s) => s.writingPath);
  const audit = useOs((s) => s.audit);

  return (
    <Panel title={title} icon={Icon} className="min-h-[560px] lg:h-full lg:min-h-0">
      <div className="relative h-40 shrink-0 overflow-hidden border-b border-rim/70">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_55%,rgba(139,92,246,0.18),transparent_65%)]" />
        <AetheronCore status={status} />
        <div className="pointer-events-none absolute inset-x-3 bottom-2 flex items-end justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.14em]">
          <span className={STATUS_META[status].text}>{STATUS_META[status].label}</span>
          {writingPath && <span className="truncate normal-case tracking-normal text-sky-300">✎ {writingPath}</span>}
        </div>
      </div>

      {blueprint && (
        <div className="border-b border-rim/70 px-4 py-2.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
            <Boxes className="h-3.5 w-3.5 text-aether-400" /> {blueprint.name}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {blueprint.entities.map((e) => (
              <span key={e.name} className="rounded-md border border-rim bg-void/60 px-1.5 py-0.5 font-mono text-[10px] text-aether-200">
                {e.name}
              </span>
            ))}
            {blueprint.screens.map((s) => (
              <span key={s} className="rounded-md bg-aether-500/10 px-1.5 py-0.5 text-[10px] text-zinc-400">{s}</span>
            ))}
          </div>
        </div>
      )}

      {audit.length > 0 && (
        <div className="border-b border-rim/70 px-4 py-2">
          <p className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
            Auditoria de arquitetura · {audit.filter((a) => a.ok).length}/{audit.length}
          </p>
          <div className="flex flex-wrap gap-1">
            {audit.map((a) => (
              <span
                key={a.id}
                title={a.hint}
                className={cn(
                  "rounded-md px-1.5 py-0.5 text-[10px]",
                  a.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-amber-500/10 text-amber-300",
                )}
              >
                {a.ok ? "✓" : "!"} {a.label}
              </span>
            ))}
          </div>
        </div>
      )}

      <ChatThread
        messages={messages.filter((m) => m.content || m.role === "user")}
        pending={generating}
        pendingLabel={writingPath ? `Escrevendo ${writingPath}…` : "Processando via Engine Aetheron Core…"}
        assistantName="Arquiteto OS"
        emptyState={
          <div className="space-y-2 py-2">
            <p className="text-sm text-zinc-400">{intro}</p>
            {ideas.map((idea) => (
              <button key={idea} type="button" className="btn-ghost w-full justify-start text-left" onClick={() => void runGeneration(store, idea)}>
                {idea}
              </button>
            ))}
          </div>
        }
      />

      {generating && thoughts && (
        <p className={cn("mx-4 mb-1 line-clamp-2 border-l-2 border-indigo-500/50 pl-2 font-mono text-[10px] text-indigo-300/80")}>
          {thoughts.slice(-220)}
        </p>
      )}
      {generating && (
        <div className="flex justify-end px-3">
          <button type="button" className="btn-ghost" onClick={() => stopGeneration(store)}>
            <Square className="h-3.5 w-3.5" /> Parar
          </button>
        </div>
      )}
      <ChatComposer
        onSend={(t) => void runGeneration(store, t)}
        disabled={generating}
        placeholder={messages.length === 0 ? placeholder : "Peça uma alteração…"}
      />
    </Panel>
  );
}
