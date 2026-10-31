"use client";

import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { AlertOctagon, BrainCircuit, CheckCheck, Cpu, Trash2, Wrench, type LucideIcon } from "lucide-react";
import type { LogKind } from "@/lib/agent/types";
import { useStudio } from "@/lib/store/studio";
import { cn } from "@/lib/utils";

const KIND_META: Record<LogKind, { icon: LucideIcon; label: string; color: string }> = {
  thought: { icon: BrainCircuit, label: "THOUGHT", color: "text-indigo-300 border-indigo-500/40" },
  tool: { icon: Wrench, label: "TOOL", color: "text-sky-300 border-sky-500/40" },
  system: { icon: Cpu, label: "SYS", color: "text-zinc-400 border-rim" },
  response: { icon: CheckCheck, label: "OUT", color: "text-emerald-300 border-emerald-500/40" },
  error: { icon: AlertOctagon, label: "ERR", color: "text-red-300 border-red-500/40" },
};

export function LogsView() {
  const logs = useStudio((s) => s.logs);
  const clearLogs = useStudio((s) => s.clearLogs);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [logs.length]);

  return (
    <>
      <div className="flex items-center justify-between px-3 pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
        <span>Trace de execução</span>
        <button type="button" className="btn-ghost" onClick={clearLogs}>
          <Trash2 className="h-3.5 w-3.5" /> Limpar
        </button>
      </div>
      <div className="scroll-thin min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-2 font-mono text-[11px]">
        {logs.length === 0 && (
          <p className="py-8 text-center text-zinc-600">Nenhum evento ainda. Execute o agente no Playground.</p>
        )}
        {logs.map((log) => {
          const meta = KIND_META[log.kind];
          return (
            <motion.div
              key={log.id}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              className="rounded-lg border border-rim/60 bg-void/60 px-2.5 py-2"
            >
              <div className="flex items-center gap-2">
                <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-px text-[9px]", meta.color)}>
                  <meta.icon className="h-3 w-3" /> {meta.label}
                </span>
                <span className="min-w-0 flex-1 truncate text-zinc-200" title={log.title}>{log.title}</span>
                <time className="shrink-0 text-zinc-600">
                  {new Date(log.ts).toLocaleTimeString("pt-BR", { hour12: false })}
                </time>
              </div>
              {log.detail && (
                <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap break-words text-zinc-500 scroll-thin">{log.detail}</pre>
              )}
            </motion.div>
          );
        })}
        <div ref={endRef} />
      </div>
    </>
  );
}
