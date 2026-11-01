"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import { Box, Cog, Cpu, Gauge, ShieldAlert, Wifi } from "lucide-react";
import { Panel } from "@/components/ui/Panel";
import { findCadSpec } from "@/lib/os/cad-generator";
import { runGeneration } from "@/lib/os-actions";
import { useOs, useOsApi } from "@/lib/store/os";

const CadViewer = dynamic(() => import("@/components/os/cad-viewer").then((m) => m.CadViewer), {
  ssr: false,
  loading: () => <div className="grid flex-1 place-items-center font-mono text-[11px] text-zinc-600">Carregando visualizador 3D…</div>,
});

const CAPABILITIES = [
  { icon: Box, title: "CAD paramétrico", text: "Carcaça sólida com recortes reais (CSG), exporta STL, OpenSCAD e DXF." },
  { icon: Cog, title: "Fixadores M3/M4", text: "Furos de passagem, rosca, inserto térmico e porca padronizados; folgas de 0,2–0,4 mm." },
  { icon: Gauge, title: "Centro de massa", text: "Massa por peça a partir do material e infill, componentes com peso real." },
  { icon: ShieldAlert, title: "Fail-safe", text: "Parada de emergência por interrupção de hardware, dead-man e watchdog." },
  { icon: Wifi, title: "Rede redundante", text: "Wi-Fi e broker MQTT primário/backup com failover automático." },
  { icon: Cpu, title: "Firmware ESP32", text: "Projeto PlatformIO pronto para compilar e gravar." },
];

/** Center stage of the Robotics division: the 3D model, or a call-to-action when there is none yet. */
export function HardwareStage() {
  const store = useOsApi();
  const files = useOs((s) => s.files);
  const generating = useOs((s) => s.generating);
  const cad = useMemo(() => findCadSpec(Object.values(files)), [files]);
  const firmwareCount = useMemo(() => Object.keys(files).filter((p) => p.startsWith("firmware/") || p.startsWith("ros2/")).length, [files]);

  return (
    <Panel
      title="Carcaça 3D / Hardware"
      icon={Box}
      className="min-h-[620px] lg:h-full lg:min-h-0"
      actions={
        firmwareCount > 0 ? (
          <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">firmware + ROS 2 · {firmwareCount} arquivos</span>
        ) : undefined
      }
    >
      {cad ? (
        <CadViewer spec={cad.spec} sourcePath={cad.path} files={files} />
      ) : (
        <div className="scroll-thin flex flex-1 flex-col items-center justify-center gap-6 overflow-y-auto p-6 text-center">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-amber-200">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" /> Divisão 3 · Robótica
            </span>
            <h2 className="bg-gradient-to-r from-amber-200 via-aether-200 to-sky-200 bg-clip-text text-2xl font-semibold text-transparent">
              {generating ? "Projetando seu robô…" : "Do texto ao robô físico"}
            </h2>
            <p className="mx-auto max-w-md text-sm text-zinc-400">
              Descreva a máquina no chat. A IA entrega a carcaça pronta para imprimir e o firmware pronto para gravar.
            </p>
          </div>
          <div className="grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {CAPABILITIES.map((c) => (
              <div key={c.title} className="rounded-xl border border-rim/70 bg-void/50 p-3 text-left">
                <c.icon className="mb-1.5 h-4 w-4 text-amber-300" />
                <p className="text-xs font-medium text-zinc-200">{c.title}</p>
                <p className="text-[11px] leading-snug text-zinc-500">{c.text}</p>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={generating}
            onClick={() => void runGeneration(store, "Rover explorador 4x4 com câmera, bateria 2x18650 e telemetria MQTT")}
          >
            <Box className="h-4 w-4" /> Gerar um rover de exemplo
          </button>
        </div>
      )}
    </Panel>
  );
}
