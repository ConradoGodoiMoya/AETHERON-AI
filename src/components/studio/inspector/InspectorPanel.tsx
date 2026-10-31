"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Atom, MessagesSquare, ScanSearch } from "lucide-react";
import { CoreViewport } from "@/components/core/CoreViewport";
import { Panel } from "@/components/ui/Panel";
import { useStudio } from "@/lib/store/studio";
import { cn } from "@/lib/utils";
import { LogsView } from "./LogsView";
import { Playground } from "./Playground";

const TABS = [
  { id: "playground", label: "Playground", icon: MessagesSquare },
  { id: "logs", label: "Raciocínio & Logs", icon: ScanSearch },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function InspectorPanel() {
  const [tab, setTab] = useState<TabId>("playground");
  const logCount = useStudio((s) => s.logs.length);

  return (
    <Panel title="Playground 3D & Inspetor" icon={Atom} className="min-h-[640px] lg:h-full lg:min-h-0">
      <CoreViewport />
      <div role="tablist" className="flex gap-1 border-b border-rim/70 px-3 pt-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "relative flex items-center gap-1.5 px-3 pb-2 pt-1 text-xs transition",
              tab === t.id ? "text-zinc-100" : "text-zinc-500 hover:text-zinc-300",
            )}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
            {t.id === "logs" && logCount > 0 && (
              <span className="rounded bg-aether-500/20 px-1 font-mono text-[10px] text-aether-300">{logCount}</span>
            )}
            {tab === t.id && (
              <motion.span layoutId="inspector-tab" className="absolute inset-x-1 -bottom-px h-px bg-aether-400 shadow-glow" />
            )}
          </button>
        ))}
      </div>
      {/* Both stay mounted so an in-flight run keeps streaming logs while you switch tabs. */}
      <div className={cn("min-h-0 flex-1 flex-col", tab === "playground" ? "flex" : "hidden")}>
        <Playground onInspect={() => setTab("logs")} />
      </div>
      <div className={cn("min-h-0 flex-1 flex-col", tab === "logs" ? "flex" : "hidden")}>
        <LogsView />
      </div>
    </Panel>
  );
}
