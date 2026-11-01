"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Check, Copy, Download, FileCode2, Flame, Stethoscope } from "lucide-react";
import { COMPONENT_BY_ID } from "@/lib/robotics/catalog";
import { generateCode } from "@/lib/robotics/codegen";
import type { Analysis } from "@/lib/robotics/electrical";
import { useBench } from "@/lib/store/bench";
import { cn } from "@/lib/utils";

type Tab = "cpp" | "ros" | "diag";

/** Live C++ firmware, ROS 2 node and electrical diagnostics for what is on the bench. */
export function CodePanel({ analysis }: { analysis: Analysis }) {
  const parts = useBench((s) => s.parts);
  const [tab, setTab] = useState<Tab>("cpp");
  const [copied, setCopied] = useState(false);
  const code = useMemo(() => generateCode(parts, analysis), [parts, analysis]);
  const burnt = parts.filter((p) => p.damaged);
  const text = tab === "cpp" ? code.cpp : code.ros;
  const fileName = tab === "cpp" ? "main.cpp" : "bench_bridge.py";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="glass flex min-h-0 flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-rim/70 px-3 py-2">
        <div className="flex gap-1" role="tablist" aria-label="Código gerado">
          {(
            [
              { id: "cpp", label: "C++ (Arduino)", icon: FileCode2 },
              { id: "ros", label: "ROS 2 (rclpy)", icon: FileCode2 },
              { id: "diag", label: `Diagnóstico${analysis.hazards.length ? ` (${analysis.hazards.length})` : ""}`, icon: Stethoscope },
            ] as const
          ).map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition", tab === t.id ? "bg-aether-500/25 text-zinc-100" : "text-zinc-500 hover:text-zinc-200")}>
              <t.icon className="h-3 w-3" /> {t.label}
            </button>
          ))}
        </div>
        {tab !== "diag" && (
          <div className="flex gap-1">
            <button type="button" onClick={() => void copy()} className="rounded-md p-1 text-zinc-400 hover:bg-white/5 hover:text-zinc-100" aria-label="Copiar código">
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            <button type="button" onClick={download} className="rounded-md p-1 text-zinc-400 hover:bg-white/5 hover:text-zinc-100" aria-label={`Baixar ${fileName}`}>
              <Download className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </header>

      {burnt.length > 0 && (
        <p className="flex items-center gap-1.5 border-b border-red-500/30 bg-red-950/40 px-3 py-1.5 text-[11px] text-red-200">
          <Flame className="h-3.5 w-3.5" /> {burnt.length} componente(s) queimado(s) foram removidos do código até serem substituídos.
        </p>
      )}
      {code.warnings.length > 0 && tab !== "diag" && (
        <ul className="space-y-0.5 border-b border-amber-500/20 bg-amber-950/20 px-3 py-1.5 text-[11px] text-amber-200">
          {code.warnings.map((w) => (
            <li key={w}>• {w}</li>
          ))}
        </ul>
      )}

      {tab === "diag" ? (
        <div className="scroll-thin min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-xs">
          <p className="text-zinc-400">
            {analysis.nets.length} rede(s) elétrica(s) · {analysis.powered.size} componente(s) energizado(s) · alvo do firmware: <span className="text-zinc-200">{code.target ?? "nenhum"}</span>
          </p>
          {analysis.hazards.length === 0 ? (
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2 text-emerald-200">Nenhum problema elétrico detectado.</p>
          ) : (
            analysis.hazards.map((h) => (
              <div key={h.id} className={cn("rounded-lg border p-2", h.severity === "severe" ? "border-red-500/40 bg-red-950/30 text-red-100" : "border-amber-500/40 bg-amber-950/30 text-amber-100")}>
                <p className="flex items-center gap-1 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5" /> {h.severity === "severe" ? "GRAVE" : "MODERADO"} · {h.title}
                </p>
                <p className="mt-0.5 opacity-90">{h.message}</p>
              </div>
            ))
          )}
          <div className="rounded-lg border border-rim p-2 text-zinc-400">
            <p className="mb-1 font-semibold text-zinc-300">Redes</p>
            {analysis.nets.map((n) => (
              <p key={n.id} className="font-mono text-[10px] leading-relaxed">
                {n.volts !== null ? `${n.volts.toFixed(1)} V` : n.pins.some((p) => p.pin.kind === "ground") ? "GND" : "sinal"} · {n.pins.map((p) => `${analysis.labels.get(p.uid) ?? COMPONENT_BY_ID.get(p.def.id)?.name}.${p.pin.label}`).join(" ↔ ")}
              </p>
            ))}
          </div>
        </div>
      ) : (
        <pre className="scroll-thin min-h-0 flex-1 overflow-auto whitespace-pre p-3 font-mono text-[11px] leading-relaxed text-zinc-300">{text}</pre>
      )}
    </section>
  );
}
