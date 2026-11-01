"use client";

import { useEffect, useMemo, useRef } from "react";
import { Activity, Gauge, X } from "lucide-react";
import { benchAudio } from "@/lib/robotics/audio";
import type { Analysis } from "@/lib/robotics/electrical";
import { measure, scopeTrace } from "@/lib/robotics/instruments";
import { useBench, type MeterMode } from "@/lib/store/bench";
import { cn } from "@/lib/utils";

const MODES: { id: MeterMode; label: string; title: string }[] = [
  { id: "V", label: "V⎓", title: "Tensão contínua" },
  { id: "mA", label: "mA", title: "Corrente da rede" },
  { id: "continuity", label: "·))", title: "Continuidade / resistência" },
];

function Multimeter({ analysis }: { analysis: Analysis }) {
  const parts = useBench((s) => s.parts);
  const probes = useBench((s) => s.probes);
  const mode = useBench((s) => s.meterMode);
  const reading = useMemo(() => measure(analysis, parts, probes, mode), [analysis, parts, probes, mode]);

  useEffect(() => {
    benchAudio.setContinuityBeep(mode === "continuity" && reading.continuity);
    return () => benchAudio.setContinuityBeep(false);
  }, [mode, reading.continuity]);

  return (
    <div className="flex min-w-0 flex-1 gap-3 rounded-xl border-2 border-amber-500/70 bg-gradient-to-b from-amber-400/90 to-amber-600/90 p-2.5 text-zinc-900 shadow-lg">
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
          <span className="flex items-center gap-1">
            <Gauge className="h-3.5 w-3.5" /> Multímetro AE-17B
          </span>
          <span>{probes.red ? (probes.black ? "pontas: ● ●" : "pontas: ● ○") : "pontas: ○ ○"}</span>
        </div>
        <div className="rounded-md border-2 border-zinc-800 bg-[#9fb59a] px-3 py-1.5 font-mono shadow-inner">
          <div className="flex items-baseline justify-end gap-2 text-[#1c2a1a]">
            <span className="text-3xl font-bold tabular-nums tracking-wider">{reading.value}</span>
            <span className="text-sm font-bold">{reading.unit}</span>
          </div>
        </div>
        <p className="mt-1 truncate text-[10px] font-medium text-zinc-900/80" title={reading.detail}>
          {reading.detail}
        </p>
      </div>
      <div className="flex flex-col justify-between gap-1">
        {MODES.map((m) => (
          <button key={m.id} type="button" title={m.title} onClick={() => useBench.getState().setMeterMode(m.id)} className={cn("w-12 rounded-md border px-1 py-0.5 font-mono text-xs font-bold", mode === m.id ? "border-zinc-900 bg-zinc-900 text-amber-300" : "border-zinc-900/40 bg-amber-200/60 text-zinc-900")}>
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Oscilloscope({ analysis }: { analysis: Analysis }) {
  const parts = useBench((s) => s.parts);
  const probe = useBench((s) => s.scopeProbe);
  const trace = useMemo(() => scopeTrace(analysis, parts, probe), [analysis, parts, probe]);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let raf = 0;
    const start = performance.now();
    const draw = (now: number) => {
      const { width: w, height: h } = canvas;
      ctx.fillStyle = "#04130d";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(52,211,153,0.14)";
      ctx.lineWidth = 1;
      for (let i = 1; i < 10; i++) {
        ctx.beginPath();
        ctx.moveTo((w / 10) * i, 0);
        ctx.lineTo((w / 10) * i, h);
        ctx.stroke();
      }
      for (let i = 1; i < 8; i++) {
        ctx.beginPath();
        ctx.moveTo(0, (h / 8) * i);
        ctx.lineTo(w, (h / 8) * i);
        ctx.stroke();
      }
      if (trace) {
        const vMax = trace.level * 1.25;
        const zero = h * 0.85;
        const scale = (h * 0.75) / vMax;
        // Slow sweep: the trigger point drifts so the trace visibly runs.
        const offset = ((now - start) / 1000) * trace.period * 0.15;
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2;
        ctx.shadowColor = "#fde047";
        ctx.shadowBlur = 6;
        ctx.beginPath();
        for (let x = 0; x <= w; x++) {
          const t = offset + (x / w) * trace.window;
          const y = zero - trace.sample(t) * scale;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(253,224,71,0.6)";
        ctx.font = "10px monospace";
        ctx.fillText("CH1", 6, 12);
      } else {
        ctx.fillStyle = "rgba(52,211,153,0.6)";
        ctx.font = "11px monospace";
        ctx.fillText("Clique em um pino para conectar a ponta CH1", 12, h / 2);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [trace]);

  const perDiv = trace ? trace.window / 10 : 0;
  const timeDiv = perDiv >= 1e-3 ? `${(perDiv * 1e3).toFixed(perDiv >= 0.1 ? 0 : 1)} ms` : `${(perDiv * 1e6).toFixed(perDiv >= 1e-5 ? 0 : 1)} µs`;
  return (
    <div className="flex min-w-0 flex-[1.3] gap-2 rounded-xl border border-zinc-600 bg-zinc-800 p-2 shadow-lg">
      <canvas ref={canvasRef} width={420} height={128} className="h-[128px] min-w-0 flex-1 rounded-md border border-zinc-900" />
      <div className="w-36 shrink-0 space-y-0.5 font-mono text-[10px] text-zinc-300">
        <p className="flex items-center gap-1 font-sans text-[10px] font-bold uppercase tracking-wider text-emerald-300">
          <Activity className="h-3.5 w-3.5" /> Osciloscópio
        </p>
        <p className="truncate text-zinc-400" title={trace?.label}>
          {trace?.label ?? "CH1 desconectado"}
        </p>
        <p>T/div: {trace ? timeDiv : "—"}</p>
        <p>V/div: {trace ? (trace.level * 1.25 / 6).toFixed(2) : "—"} V</p>
        <p>Freq: {trace?.frequency ?? "—"}</p>
        <p>Vpp: {trace ? trace.level.toFixed(2) : "—"} V</p>
      </div>
    </div>
  );
}

/** Bench instruments dock: multimeter and oscilloscope wired to the probes placed on pins. */
export function InstrumentsPanel({ analysis }: { analysis: Analysis }) {
  const tool = useBench((s) => s.tool);
  if (tool === "select") return null;
  return (
    <div className="relative flex flex-wrap gap-2 border-t border-rim/70 bg-panel/95 p-2">
      {tool === "meter" ? <Multimeter analysis={analysis} /> : <Oscilloscope analysis={analysis} />}
      <button type="button" onClick={() => useBench.getState().setTool("select")} className="absolute right-1 top-1 rounded p-0.5 text-zinc-500 hover:text-zinc-200" aria-label="Fechar instrumento">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
