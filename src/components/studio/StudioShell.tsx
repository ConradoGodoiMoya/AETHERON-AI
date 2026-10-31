"use client";

import { useEffect } from "react";
import { useStudio } from "@/lib/store/studio";
import { TopBar } from "./TopBar";
import { ConfigPanel } from "./config/ConfigPanel";
import { CopilotChat } from "./CopilotChat";
import { InspectorPanel } from "./inspector/InspectorPanel";

export function StudioShell() {
  useEffect(() => {
    void useStudio.persist.rehydrate();
  }, []);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TopBar />
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.1fr)_minmax(320px,1fr)] 2xl:grid-cols-[360px_minmax(0,1fr)_520px] lg:overflow-hidden">
        <ConfigPanel />
        <CopilotChat />
        <InspectorPanel />
      </main>
    </div>
  );
}
