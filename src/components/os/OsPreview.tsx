"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bug, Monitor, MonitorPlay, RefreshCw, Smartphone, Tablet, Wrench } from "lucide-react";
import { Panel } from "@/components/ui/Panel";
import type { OsDevice } from "@/lib/os/types";
import { PREVIEW_ENTRY } from "@/lib/os/types";
import { runGeneration } from "@/lib/os-actions";
import { useOs, useOsApi } from "@/lib/store/os";
import { cn } from "@/lib/utils";

const DEVICES: Record<OsDevice, { label: string; width: number; height: number; icon: typeof Monitor }> = {
  desktop: { label: "Computador", width: 1280, height: 800, icon: Monitor },
  tablet: { label: "Tablet", width: 820, height: 1180, icon: Tablet },
  mobile: { label: "Celular", width: 390, height: 844, icon: Smartphone },
};

/**
 * Injected first into the generated page: forwards runtime errors, rejected promises
 * and console.error to the canvas so they can be shown and auto-fixed.
 */
const ERROR_BRIDGE = `<script>(function(){
  function send(level, message){ try { parent.postMessage({ __aetheron: true, level: level, message: String(message).slice(0, 1500) }, "*"); } catch (e) {} }
  window.addEventListener("error", function(e){ send("error", (e.message || "Erro") + (e.lineno ? " (linha " + e.lineno + ")" : "")); });
  window.addEventListener("unhandledrejection", function(e){ send("error", "Promise rejeitada: " + (e.reason && e.reason.message || e.reason)); });
  var ce = console.error; console.error = function(){ send("error", Array.prototype.join.call(arguments, " ")); ce.apply(console, arguments); };
  var cw = console.warn; console.warn = function(){ var m = Array.prototype.join.call(arguments, " "); if (!/cdn.tailwindcss.com should not be used in production|in-browser Babel transformer/.test(m)) send("warn", m); cw.apply(console, arguments); };
})();</script>`;

function withErrorBridge(html: string): string {
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${ERROR_BRIDGE}`) : ERROR_BRIDGE + html;
}

export function OsPreview() {
  const store = useOsApi();
  const preview = useOs((s) => s.files[PREVIEW_ENTRY]);
  const device = useOs((s) => s.device);
  const setDevice = useOs((s) => s.setDevice);
  const nonce = useOs((s) => s.previewNonce);
  const issues = useOs((s) => s.issues);
  const generating = useOs((s) => s.generating);
  const reloadPreview = useOs((s) => s.reloadPreview);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  const srcDoc = useMemo(() => (preview ? withErrorBridge(preview.content) : null), [preview]);
  const size = DEVICES[device];

  // Only accept messages coming from our own preview frame.
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const data = e.data as { __aetheron?: boolean; level?: "error" | "warn"; message?: string };
      if (!data?.__aetheron || !data.message) return;
      store.getState().pushIssue({ level: data.level === "warn" ? "warn" : "error", message: data.message });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [store]);

  // Fit the device frame into the available stage.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const fit = () => {
      const { width, height } = stage.getBoundingClientRect();
      setScale(Math.min(1, (width - 24) / size.width, (height - 24) / size.height));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [size.width, size.height]);

  const errors = issues.filter((i) => i.level === "error");

  return (
    <Panel
      title="Visualização"
      icon={MonitorPlay}
      className="min-h-[560px] lg:h-full lg:min-h-0"
      actions={
        <div className="flex items-center gap-1">
          {(Object.keys(DEVICES) as OsDevice[]).map((d) => {
            const Icon = DEVICES[d].icon;
            return (
              <button
                key={d}
                type="button"
                onClick={() => setDevice(d)}
                aria-pressed={device === d}
                title={DEVICES[d].label}
                className={cn(
                  "grid h-7 w-7 place-items-center rounded-md border transition",
                  device === d ? "border-aether-500/60 bg-aether-500/15 text-aether-200" : "border-transparent text-zinc-500 hover:text-zinc-200",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            );
          })}
          <button type="button" onClick={reloadPreview} title="Recarregar" className="grid h-7 w-7 place-items-center rounded-md text-zinc-500 hover:text-zinc-200">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      }
    >
      <div ref={stageRef} className="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-[radial-gradient(circle_at_50%_40%,rgba(139,92,246,0.08),transparent_70%)]">
        {srcDoc ? (
          <div
            className="overflow-hidden rounded-xl border border-rim shadow-glow-strong"
            style={{ width: size.width * scale, height: size.height * scale }}
          >
            <iframe
              key={`${nonce}-${device}`}
              ref={iframeRef}
              title="Pré-visualização do app gerado"
              srcDoc={srcDoc}
              // No allow-same-origin: generated code can't reach the studio's cookies or storage.
              sandbox="allow-scripts allow-forms allow-modals allow-popups"
              className="origin-top-left border-0 bg-void"
              style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}
            />
          </div>
        ) : (
          <p className="max-w-xs text-center text-sm text-zinc-600">
            {generating ? "Aguardando o protótipo navegável (preview.html)…" : "O protótipo do seu SaaS aparece aqui, em computador, tablet e celular."}
          </p>
        )}
        <span className="absolute left-3 top-2 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
          {size.label} · {size.width}×{size.height} · {Math.round(scale * 100)}%
        </span>
      </div>

      <div className="border-t border-rim/70">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
            <Bug className="h-3.5 w-3.5" /> Console
            <span className={cn("rounded px-1", errors.length > 0 ? "bg-red-500/20 text-red-300" : "bg-emerald-500/10 text-emerald-300")}>
              {errors.length > 0 ? `${errors.length} erro(s)` : "sem erros"}
            </span>
          </span>
          <button
            type="button"
            className="btn-primary h-7 px-2.5 text-xs"
            disabled={errors.length === 0 || generating}
            onClick={() => void runGeneration(store, "Corrija os erros detectados na pré-visualização.", errors.map((e) => e.message))}
          >
            <Wrench className="h-3.5 w-3.5" /> Auto-corrigir
          </button>
        </div>
        {issues.length > 0 && (
          <ul className="scroll-thin max-h-28 space-y-1 overflow-y-auto px-3 pb-2 font-mono text-[10.5px]">
            {issues.map((i) => (
              <li key={i.id} className={cn("flex gap-1.5", i.level === "error" ? "text-red-300" : "text-amber-300")}>
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                <span className="break-all">{i.message}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
