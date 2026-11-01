"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Activity, ArrowLeft, Box, Cable, FileUp, FlaskConical, Gauge, MousePointer2, RotateCw, Square, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { benchAudio } from "@/lib/robotics/audio";
import { COMPONENTS, COMPONENT_BY_ID } from "@/lib/robotics/catalog";
import { removeCadModel, saveCadModel, useCadModelUrl } from "@/lib/robotics/cad-models";
import { analyzeCircuit } from "@/lib/robotics/electrical";
import { geometryOf } from "@/lib/robotics/geometry";
import type { PlacedPart, Wire } from "@/lib/robotics/types";
import { useBench, type BenchTool, type Fire } from "@/lib/store/bench";
import { cn } from "@/lib/utils";
import { BenchCanvas, WORLD } from "./BenchCanvas";
import { CodePanel } from "./CodePanel";
import { HazardOverlay } from "./HazardOverlay";
import { InstrumentsPanel } from "./InstrumentsPanel";
import { LibraryPanel } from "./LibraryPanel";

const WIRE_COLORS = [
  { id: "auto", label: "Auto", swatch: "conic-gradient(#ef4444 0 25%, #18181b 0 50%, #eab308 0 75%, #22c55e 0)" },
  { id: "#ef4444", label: "VCC", swatch: "#ef4444" },
  { id: "#18181b", label: "GND", swatch: "#18181b" },
  { id: "#eab308", label: "Sinal", swatch: "#eab308" },
  { id: "#22c55e", label: "Dados", swatch: "#22c55e" },
  { id: "#3b82f6", label: "Azul", swatch: "#3b82f6" },
  { id: "#f8fafc", label: "Branco", swatch: "#f8fafc" },
] as const;

const Bench3D = dynamic(() => import("./Bench3D").then((m) => m.Bench3D), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center text-xs text-zinc-500">Carregando motor 3D…</div>,
});

const TOOLS: { id: BenchTool; label: string; icon: typeof Gauge; hint: string }[] = [
  { id: "select", label: "Montar", icon: MousePointer2, hint: "Arrastar peças e ligar fios" },
  { id: "meter", label: "Multímetro", icon: Gauge, hint: "Clique em dois pinos: ponta vermelha e preta" },
  { id: "scope", label: "Osciloscópio", icon: Activity, hint: "Clique em um pino para a ponta CH1" },
];

/** Rotate / import a real CAD model (.glb) for the selected component type. */
function SelectionTools() {
  const selected = useBench((s) => s.selected);
  const parts = useBench((s) => s.parts);
  const part = selected?.type === "part" ? parts.find((p) => p.uid === selected.id) : undefined;
  const def = part && COMPONENT_BY_ID.get(part.defId);
  const modelUrl = useCadModelUrl(def?.id ?? "");
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  if (!part || !def) return null;
  return (
    <div className="flex items-center gap-1">
      <button type="button" className="btn-ghost" onClick={() => useBench.getState().rotatePart(part.uid)} title="Girar 90° (R)">
        <RotateCw className="h-3.5 w-3.5" />
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".glb,model/gltf-binary"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setError(null);
          saveCadModel(def.id, file).catch((err: unknown) => setError(err instanceof Error ? err.message : "Falha ao importar o modelo."));
        }}
      />
      <button type="button" className="btn-ghost" onClick={() => fileRef.current?.click()} title={`Importar modelo CAD real (.glb) para ${def.name}`}>
        <FileUp className="h-3.5 w-3.5" /> <span className="hidden 2xl:inline">{modelUrl ? "Trocar CAD" : "CAD .glb"}</span>
      </button>
      {modelUrl && (
        <button type="button" className="btn-ghost" onClick={() => void removeCadModel(def.id)} title="Voltar ao modelo procedural">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      {error && (
        <span className="max-w-56 truncate text-[10px] text-red-300" title={error}>
          {error}
        </span>
      )}
    </div>
  );
}

const byName = (name: string) => COMPONENTS.find((c) => c.name === name)?.id ?? "";

/** Example: ESP32 rover module with a classic mistake (HC-SR04 ECHO at 5 V straight into a 3.3 V GPIO). */
function demoCircuit(): { parts: PlacedPart[]; wires: Wire[] } {
  const p = (uid: string, name: string, x: number, y: number): PlacedPart => ({ uid, defId: byName(name), x, y, damaged: false });
  const parts = [
    p("chassis", "Chassi 4WD acrílico duplo andar", 120, 120),
    p("esp", "DOIT ESP32 DevKit V1", 186, 170),
    p("us", "HC-SR04", 640, 150),
    p("servo", "Servo SG90 (9 g)", 640, 420),
    p("buck", "Regulador buck LM2596 fixo 5 V", 380, 560),
    p("bat", "Bateria LiPo 2S 7.4 V 2200 mAh 50C (XT60)", 120, 560),
  ];
  let n = 0;
  const w = (a: string, ap: string, b: string, bp: string, color: string): Wire => ({ id: `demo-${n++}`, from: { uid: a, pinId: ap }, to: { uid: b, pinId: bp }, color });
  const wires = [
    w("esp", "5V", "us", "VCC", "#ef4444"),
    w("esp", "GND", "us", "GND", "#18181b"),
    w("esp", "GPIO5", "us", "TRIG", "#eab308"),
    w("esp", "GPIO18", "us", "ECHO", "#eab308"),
    w("bat", "+", "buck", "IN+", "#ef4444"),
    w("bat", "-", "buck", "IN-", "#18181b"),
    w("buck", "OUT+", "servo", "V+", "#ef4444"),
    w("buck", "OUT-", "servo", "GND", "#18181b"),
    w("servo", "GND", "esp", "GND2", "#18181b"),
    w("esp", "GPIO13", "servo", "SIG", "#eab308"),
  ];
  return { parts: parts.filter((x) => x.defId), wires };
}

/** Aetheron Robotics Studio — bancada de simulação com segurança elétrica e código em tempo real. */
export function BenchShell() {
  const parts = useBench((s) => s.parts);
  const wires = useBench((s) => s.wires);
  const phase = useBench((s) => s.phase);
  const countdown = useBench((s) => s.countdown);
  const selected = useBench((s) => s.selected);
  const wireColor = useBench((s) => s.wireColor);
  const muted = useBench((s) => s.muted);
  const view = useBench((s) => s.view);
  const tool = useBench((s) => s.tool);
  const scrollRef = useRef<HTMLDivElement>(null);
  const alerted = useRef(new Set<string>());

  const analysis = useMemo(() => analyzeCircuit(parts, wires), [parts, wires]);
  const severe = analysis.hazards.find((h) => h.severity === "severe") ?? null;

  useEffect(() => benchAudio.setMuted(muted), [muted]);
  useEffect(() => () => benchAudio.stopAll(), []);

  // Moderate faults: one toast + sizzle per new fault (a fault that is fixed and recreated alerts again).
  useEffect(() => {
    const store = useBench.getState();
    const current = new Set(analysis.hazards.map((h) => h.id));
    for (const h of analysis.hazards) {
      if (h.severity !== "moderate" || alerted.current.has(h.id)) continue;
      store.pushToast({ id: h.id, title: "⚠️ ALERTA DE CURTO-CIRCUITO", message: h.message, tone: "warn" });
      benchAudio.sizzle();
      window.setTimeout(() => useBench.getState().dismissToast(h.id), 8000);
    }
    alerted.current = current;
  }, [analysis.hazards]);

  // Severe faults: start / abort the 10-second countdown.
  useEffect(() => {
    const store = useBench.getState();
    if (store.phase === "idle" && severe) {
      store.startCountdown(severe);
      benchAudio.startAlarm();
    } else if (store.phase === "countdown" && !severe) {
      store.abortCountdown();
      benchAudio.stopAlarm();
      store.pushToast({ id: "saved", title: "Curto desfeito a tempo", message: "A ligação perigosa foi removida antes de o circuito pegar fogo.", tone: "ok" });
      window.setTimeout(() => useBench.getState().dismissToast("saved"), 5000);
    }
  }, [severe]);

  useEffect(() => {
    if (phase !== "countdown") return;
    const timer = window.setInterval(() => useBench.getState().tick(), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Zero: set the faulty parts on fire.
  useEffect(() => {
    if (phase !== "countdown" || countdown > 0) return;
    const store = useBench.getState();
    const fires: Fire[] = (store.incident?.parts ?? []).flatMap((uid) => {
      const part = store.parts.find((p) => p.uid === uid);
      const def = part && COMPONENT_BY_ID.get(part.defId);
      if (!part || !def) return [];
      const g = geometryOf(def);
      return [{ uid, x: part.x + g.w / 2, y: part.y + g.h / 2, intensity: 1 }];
    });
    store.ignite(fires);
    benchAudio.ignite();
  }, [phase, countdown]);

  // Delete / Backspace removes the selection (outside text fields).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        useBench.getState().removeSelected();
      }
      if (e.key === "Escape") useBench.getState().select(null);
      if (e.key === "r" || e.key === "R") {
        const sel = useBench.getState().selected;
        if (sel?.type === "part") useBench.getState().rotatePart(sel.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const addAtCenter = (defId: string) => {
    const def = COMPONENT_BY_ID.get(defId);
    if (!def) return;
    const el = scrollRef.current;
    if (!el || useBench.getState().view === "3d") {
      // 3D view: drop next to the existing build so it is visible from the current camera.
      const placed = useBench.getState().parts;
      const x = placed.length ? Math.min(WORLD.w - 300, Math.max(...placed.map((p) => p.x)) + 260) : 200;
      const y = placed.length ? Math.min(...placed.map((p) => p.y)) : 200;
      useBench.getState().addPart(defId, Math.round(x / 10) * 10, Math.round(y / 10) * 10);
      return;
    }
    const g = geometryOf(def);
    const x = Math.min(WORLD.w - g.w, el.scrollLeft + el.clientWidth / 2 - g.w / 2 + (Math.random() * 60 - 30));
    const y = Math.min(WORLD.h - g.h, el.scrollTop + el.clientHeight / 2 - g.h / 2 + (Math.random() * 60 - 30));
    useBench.getState().addPart(defId, Math.round(x / 10) * 10, Math.round(y / 10) * 10);
  };

  const loadDemo = () => {
    benchAudio.stopAll();
    alerted.current = new Set();
    const demo = demoCircuit();
    useBench.getState().loadDemo(demo.parts, demo.wires);
    benchAudio.click();
  };

  const status =
    phase === "fire" ? { text: "EM CHAMAS", tone: "text-red-300 border-red-500/50 bg-red-950/50" } : phase === "countdown" ? { text: `CURTO GRAVE · ${countdown}s`, tone: "text-red-200 border-red-500/50 bg-red-950/50 animate-pulse" } : analysis.hazards.length > 0 ? { text: `${analysis.hazards.length} alerta(s)`, tone: "text-amber-200 border-amber-500/40 bg-amber-950/40" } : { text: parts.length ? "Circuito seguro" : "Bancada vazia", tone: "text-emerald-200 border-emerald-500/30 bg-emerald-950/30" };

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <AppHeader
        actions={
          <Link href="/robotics" className="btn-ghost" title="Voltar ao projeto com IA">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Projeto com IA</span>
          </Link>
        }
      />
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[300px_minmax(0,1fr)_minmax(320px,420px)] lg:overflow-hidden">
        <LibraryPanel onAdd={addAtCenter} />

        <section className="glass relative flex min-h-[560px] flex-col overflow-hidden lg:min-h-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-rim/70 px-3 py-2">
            <h1 className="mr-1 text-xs font-semibold uppercase tracking-[0.16em] text-zinc-300">Bancada</h1>
            <span className={cn("rounded-md border px-2 py-0.5 font-mono text-[10px]", status.tone)}>{status.text}</span>
            <div className="flex rounded-lg border border-rim p-0.5" role="radiogroup" aria-label="Vista">
              {(["2d", "3d"] as const).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => useBench.getState().setView(v)} className={cn("flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase", view === v ? "bg-aether-500/30 text-zinc-100" : "text-zinc-500 hover:text-zinc-200")}>
                  {v === "2d" ? <Square className="h-3 w-3" /> : <Box className="h-3 w-3" />} {v}
                </button>
              ))}
            </div>
            <div className="flex rounded-lg border border-rim p-0.5" role="radiogroup" aria-label="Ferramenta">
              {TOOLS.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={tool === t.id} title={t.hint} onClick={() => useBench.getState().setTool(t.id)} className={cn("flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]", tool === t.id ? "bg-amber-500/25 text-amber-100" : "text-zinc-500 hover:text-zinc-200")}>
                  <t.icon className="h-3 w-3" /> <span className="hidden xl:inline">{t.label}</span>
                </button>
              ))}
            </div>
            <SelectionTools />
            <div className="ml-auto flex items-center gap-1" role="radiogroup" aria-label="Cor do fio">
              <Cable className="mr-0.5 h-3.5 w-3.5 text-zinc-500" />
              {WIRE_COLORS.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={wireColor === c.id} title={`Fio: ${c.label}`} onClick={() => useBench.getState().setWireColor(c.id)} className={cn("h-5 w-5 rounded-full border-2 transition", wireColor === c.id ? "border-aether-300 scale-110" : "border-zinc-700")} style={{ background: c.swatch }} />
              ))}
            </div>
            <button type="button" className="btn-ghost" onClick={loadDemo} title="Carregar circuito de exemplo">
              <FlaskConical className="h-3.5 w-3.5" /> <span className="hidden 2xl:inline">Exemplo</span>
            </button>
            <button type="button" className="btn-ghost" onClick={() => useBench.getState().removeSelected()} disabled={!selected} title="Excluir seleção (Delete)">
              <X className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                benchAudio.stopAll();
                useBench.getState().clear();
              }}
              title="Limpar bancada"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <button type="button" className="btn-ghost" onClick={() => useBench.getState().setMuted(!muted)} title={muted ? "Ativar som" : "Silenciar"} aria-pressed={muted}>
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div className="relative min-h-0 flex-1">
            {view === "3d" ? (
              <div className="absolute inset-0 bg-[#06070a]">
                <Bench3D analysis={analysis} />
              </div>
            ) : (
              <div ref={scrollRef} className="scroll-thin absolute inset-0 overflow-auto bg-[#07080b]">
                <BenchCanvas analysis={analysis} />
              </div>
            )}
            {parts.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <div className="pointer-events-auto max-w-sm rounded-2xl border border-rim bg-panel/90 p-5 text-center">
                  <p className="text-sm font-semibold text-zinc-100">Monte seu circuito</p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">Arraste componentes da biblioteca, ligue pinos arrastando de um pino a outro e solte módulos perto dos furos de um chassi para encaixá-los. O código C++ e ROS 2 aparece ao lado em tempo real.</p>
                  <button type="button" className="btn-primary mx-auto mt-3" onClick={loadDemo}>
                    <FlaskConical className="h-4 w-4" /> Carregar exemplo
                  </button>
                </div>
              </div>
            )}
            <HazardOverlay />
          </div>
          <InstrumentsPanel analysis={analysis} />
          <p className="border-t border-rim/70 px-3 py-1 text-[10px] text-zinc-500">
            {view === "3d" ? "3D: clique em um pino e depois em outro para ligar · arraste peças · botão direito move a câmera" : "2D: arraste do pino para ligar"} · R gira a peça · Delete remove · Fios: vermelho = VCC, preto = GND, amarelo/verde = sinal/dados
          </p>
        </section>

        <CodePanel analysis={analysis} />
      </main>
    </div>
  );
}
