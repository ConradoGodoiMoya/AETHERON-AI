"use client";

import dynamic from "next/dynamic";
import { STATUS_META } from "@/components/studio/StatusPill";
import { useStudio } from "@/lib/store/studio";
import { cn } from "@/lib/utils";

// WebGL only exists in the browser — skip SSR for the 3D scene.
const AetheronCore = dynamic(() => import("./AetheronCore"), {
  ssr: false,
  loading: () => (
    <div className="grid h-full place-items-center font-mono text-[11px] text-zinc-600">Inicializando núcleo…</div>
  ),
});

export function CoreViewport() {
  const status = useStudio((s) => s.coreStatus);
  const name = useStudio((s) => s.config.identity.name);
  const tools = useStudio((s) => s.config.tools.filter((t) => t.enabled).length);
  const docs = useStudio((s) => s.config.knowledge.length);

  return (
    <div className="relative h-56 shrink-0 overflow-hidden border-b border-rim/70 sm:h-64">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_55%,rgba(139,92,246,0.18),transparent_65%)]" />
      <AetheronCore status={status} />

      {/* HUD */}
      <div className="pointer-events-none absolute inset-0 p-3 font-mono text-[10px] uppercase tracking-[0.14em]">
        <span className="absolute left-2 top-2 h-3 w-3 border-l border-t border-aether-500/60" />
        <span className="absolute right-2 top-2 h-3 w-3 border-r border-t border-aether-500/60" />
        <span className="absolute bottom-2 left-2 h-3 w-3 border-b border-l border-aether-500/60" />
        <span className="absolute bottom-2 right-2 h-3 w-3 border-b border-r border-aether-500/60" />
        <div className="flex justify-between text-zinc-500">
          <span>Núcleo · {name}</span>
          <span className={cn(STATUS_META[status].text)}>{STATUS_META[status].label}</span>
        </div>
        <div className="absolute bottom-3 left-3 right-3 flex justify-between text-zinc-600">
          <span>Ferramentas {tools}</span>
          <span>RAG {docs} docs</span>
        </div>
        {status !== "idle" && (
          <div className="absolute inset-x-0 top-0 h-full overflow-hidden opacity-40">
            <div className="h-1/3 w-full animate-scan bg-gradient-to-b from-transparent via-aether-500/15 to-transparent" />
          </div>
        )}
      </div>
    </div>
  );
}
