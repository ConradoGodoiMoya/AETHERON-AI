"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function ConfigModule({
  title,
  icon: Icon,
  badge,
  highlight,
  defaultOpen = false,
  children,
}: {
  title: string;
  icon: LucideIcon;
  badge?: string;
  /** Pulses the module when the co-pilot just changed it. */
  highlight?: boolean;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (highlight) setOpen(true);
  }, [highlight]);

  return (
    <div
      className={cn(
        "rounded-xl border bg-void/40 transition-colors duration-700",
        highlight ? "border-aether-500/70 shadow-glow-strong" : "border-rim/70",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
      >
        <span className="grid h-7 w-7 place-items-center rounded-lg border border-rim bg-panel text-aether-400">
          <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
        </span>
        <span className="flex-1 text-sm font-medium text-zinc-200">{title}</span>
        {badge && <span className="rounded-md bg-aether-500/10 px-1.5 py-0.5 font-mono text-[10px] text-aether-300">{badge}</span>}
        <ChevronDown className={cn("h-4 w-4 text-zinc-500 transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="space-y-3 border-t border-rim/60 px-3 pb-3 pt-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
