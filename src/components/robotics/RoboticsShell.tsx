"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Bot, CircuitBoard, Plus } from "lucide-react";
import { OsChat } from "@/components/os/OsChat";
import { OsFiles } from "@/components/os/OsFiles";
import { AppHeader } from "@/components/shell/AppHeader";
import { StatusPill } from "@/components/studio/StatusPill";
import { fetchProjects } from "@/lib/os-actions";
import { useOs, useOsApi } from "@/lib/store/os";
import { HardwareStage } from "./HardwareStage";

const ROBOT_IDEAS = [
  "Robô seguidor de linha com ESP32, 2 motores N20, driver TB6612 e 5 sensores IR",
  "Rover explorador 4x4 com câmera, bateria 2x18650 e telemetria MQTT",
  "Braço robótico de 4 eixos com servos MG996R e base giratória",
  "Gabinete IP54 para sensor ambiental com ESP32 e display OLED",
];

/** Divisão 3 — Robótica & Hardware: CAD 3D em destaque, firmware e arquivos de fabricação. */
export function RoboticsShell() {
  const store = useOsApi();
  const status = useOs((s) => s.status);
  const auth = useOs((s) => s.auth);
  const generating = useOs((s) => s.generating);
  const reset = useOs((s) => s.reset);

  useEffect(() => {
    fetchProjects(store).catch(() => store.getState().setAuth({ mode: "local" }, false));
  }, [store]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <AppHeader
        account={auth.mode === "authenticated" ? auth.email : auth.mode === "local" ? null : undefined}
        actions={
          <>
            <StatusPill status={status} />
            <Link href="/robotics/bench" className="btn-ghost text-amber-200" title="Bancada de simulação com 1.500+ componentes">
              <CircuitBoard className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Bancada de simulação</span>
            </Link>
            <button type="button" className="btn-ghost" onClick={reset} disabled={generating} title="Novo robô">
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Novo robô</span>
            </button>
          </>
        }
      />
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.7fr)_minmax(260px,0.85fr)] lg:overflow-hidden">
        <OsChat
          title="Engenharia de Robôs"
          icon={Bot}
          ideas={ROBOT_IDEAS}
          intro="Descreva o robô ou dispositivo. Eu projeto a carcaça em CAD (fixadores M3/M4, folgas de impressão, centro de massa) e gero o firmware ESP32 com parada de emergência e comunicação redundante."
          placeholder="Quero um robô que…"
        />
        <HardwareStage />
        <OsFiles />
      </main>
    </div>
  );
}
