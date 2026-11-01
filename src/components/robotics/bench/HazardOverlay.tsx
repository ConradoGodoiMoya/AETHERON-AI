"use client";

import { CheckCircle2, Flame, RefreshCcw, ShieldAlert, X } from "lucide-react";
import { useBench } from "@/lib/store/bench";
import { cn } from "@/lib/utils";

const SEQUENCE = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];

/** Toasts (moderate faults), the critical countdown and the post-fire replacement prompt. */
export function HazardOverlay() {
  const toasts = useBench((s) => s.toasts);
  const dismiss = useBench((s) => s.dismissToast);
  const phase = useBench((s) => s.phase);
  const countdown = useBench((s) => s.countdown);
  const incident = useBench((s) => s.incident);
  const fires = useBench((s) => s.fires);
  const parts = useBench((s) => s.parts);
  const replaceBurnt = useBench((s) => s.replaceBurnt);
  const burnt = parts.filter((p) => p.damaged).length;

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex flex-col items-center gap-2 px-3" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={cn(
              "pointer-events-auto flex w-full max-w-xl items-start gap-3 rounded-xl border px-4 py-3 shadow-2xl backdrop-blur-md",
              t.tone === "warn" ? "border-amber-400/50 bg-amber-950/85 text-amber-100" : "border-emerald-400/40 bg-emerald-950/85 text-emerald-100",
            )}
          >
            {t.tone === "warn" ? <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold tracking-wide">{t.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed opacity-90">{t.message}</p>
            </div>
            <button type="button" onClick={() => dismiss(t.id)} className="rounded p-0.5 opacity-70 hover:opacity-100" aria-label="Fechar alerta">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {phase === "countdown" && incident && (
        <div className="critical-flash pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-4" role="alertdialog" aria-live="assertive" aria-label="Alerta crítico de curto-circuito">
          <div className="pointer-events-auto max-w-2xl rounded-2xl border-2 border-red-500 bg-black/80 px-6 py-5 text-center shadow-[0_0_80px_rgba(239,68,68,0.6)]">
            <p className="text-sm font-black uppercase tracking-[0.2em] text-red-400">🚨 Alerta crítico · {incident.title}</p>
            <p className="mt-3 text-lg font-bold leading-snug text-white sm:text-xl">
              Seu circuito vai pegar fogo em{" "}
              {SEQUENCE.map((n, i) => (
                <span key={n} className={cn("font-mono transition", n === countdown ? "text-4xl text-red-400" : n > countdown ? "text-zinc-600 line-through decoration-red-500/60" : "text-zinc-300")}>
                  {n}
                  {i < SEQUENCE.length - 1 ? (n === 0 ? "" : "... ") : "!"}
                </span>
              ))}
            </p>
            <p className="mt-3 text-xs text-red-100/90">{incident.message}</p>
            <p className="mt-3 text-[11px] font-semibold text-amber-200">Desfaça a ligação agora: selecione o fio tracejado em vermelho e pressione Delete.</p>
          </div>
        </div>
      )}

      {phase === "fire" && fires.length > 0 && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-xl border border-red-500/60 bg-black/80 px-4 py-2 text-center">
          <p className="flex items-center gap-2 text-sm font-bold text-red-300">
            <Flame className="h-4 w-4 animate-pulse" /> CIRCUITO EM CHAMAS · DANIFICADO / QUEIMADO
          </p>
          <p className="text-[11px] text-zinc-300">Pegue o extintor: clique e segure sobre as chamas até apagá-las por completo.</p>
          <div className="mx-auto mt-1.5 h-1.5 w-56 overflow-hidden rounded-full bg-zinc-800">
            <div className="h-full bg-gradient-to-r from-amber-400 to-red-500 transition-all" style={{ width: `${Math.round((fires.reduce((s, f) => s + f.intensity, 0) / fires.length) * 100)}%` }} />
          </div>
        </div>
      )}

      {(phase === "extinguished" || (phase === "idle" && burnt > 0)) && (
        <div className="absolute left-1/2 top-3 z-30 w-[min(92%,30rem)] -translate-x-1/2 rounded-xl border border-emerald-500/40 bg-black/85 px-4 py-3 text-center shadow-2xl">
          <p className="text-sm font-bold text-emerald-300">{phase === "extinguished" ? "Fogo apagado." : "Há componentes queimados na bancada."}</p>
          <p className="mt-0.5 text-xs text-zinc-300">{burnt} componente(s) danificado(s). A substituição remove também os fios que causaram o curto.</p>
          <button type="button" onClick={replaceBurnt} className="btn-primary mx-auto mt-2">
            <RefreshCcw className="h-4 w-4" /> Substituir componentes queimados
          </button>
        </div>
      )}
    </>
  );
}
