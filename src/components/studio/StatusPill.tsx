import type { CoreStatus } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

export const STATUS_META: Record<CoreStatus, { label: string; dot: string; text: string }> = {
  idle: { label: "Em espera", dot: "bg-aether-400", text: "text-aether-200" },
  thinking: { label: "Raciocinando", dot: "bg-indigo-400", text: "text-indigo-200" },
  coding: { label: "Codificando", dot: "bg-emerald-400", text: "text-emerald-200" },
  tool: { label: "Executando ferramenta", dot: "bg-signal-info", text: "text-sky-200" },
  responding: { label: "Respondendo", dot: "bg-signal-ok", text: "text-emerald-200" },
  error: { label: "Falha", dot: "bg-signal-err", text: "text-red-200" },
};

export function StatusPill({ status }: { status: CoreStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border border-rim bg-panel/80 px-2.5 py-1 font-mono text-[11px]",
        meta.text,
      )}
      role="status"
      aria-live="polite"
    >
      <span className="relative flex h-2 w-2">
        {status !== "idle" && <span className={cn("absolute inset-0 animate-ping rounded-full opacity-70", meta.dot)} />}
        <span className={cn("relative h-2 w-2 rounded-full", meta.dot)} />
      </span>
      {meta.label}
    </span>
  );
}
