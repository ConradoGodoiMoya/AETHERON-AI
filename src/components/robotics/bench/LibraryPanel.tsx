"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { BatteryCharging, Boxes, Cpu, Gauge, Layers, Plus, Radio, Search, Shapes, Zap } from "lucide-react";
import { categoryCounts, COMPONENTS, countMatches, searchComponents } from "@/lib/robotics/catalog";
import { CATEGORY_LABEL, type Category } from "@/lib/robotics/types";
import { cn } from "@/lib/utils";

const ICONS: Record<Category | "all", typeof Cpu> = {
  all: Layers,
  mcu: Cpu,
  sensor: Gauge,
  actuator: Zap,
  comms: Radio,
  power: BatteryCharging,
  passive: Shapes,
  structure: Boxes,
};

const ORDER: (Category | "all")[] = ["all", "mcu", "sensor", "actuator", "comms", "power", "passive", "structure"];

/** Searchable catalogue of 1,500+ real parts; drag onto the bench or click + to add. */
export function LibraryPanel({ onAdd }: { onAdd: (defId: string) => void }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const deferred = useDeferredValue(query);
  const counts = useMemo(categoryCounts, []);
  const results = useMemo(() => searchComponents(deferred, category, 150), [deferred, category]);
  const total = useMemo(() => countMatches(deferred, category), [deferred, category]);

  return (
    <section className="glass flex min-h-0 flex-col overflow-hidden">
      <header className="border-b border-rim/70 p-3">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-300">Biblioteca</h2>
          <span className="font-mono text-[10px] text-aether-300">{COMPONENTS.length.toLocaleString("pt-BR")} componentes</span>
        </div>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ESP32, MPU6050, LiPo 3S, NEMA 17…" className="field pl-8 text-xs" aria-label="Buscar componentes" />
        </label>
        <div className="mt-2 flex flex-wrap gap-1" role="tablist" aria-label="Categorias">
          {ORDER.map((c) => {
            const Icon = ICONS[c];
            const n = c === "all" ? COMPONENTS.length : counts[c];
            return (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={category === c}
                onClick={() => setCategory(c)}
                title={c === "all" ? "Todas" : CATEGORY_LABEL[c]}
                className={cn("flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] transition", category === c ? "border-aether-500/60 bg-aether-500/20 text-zinc-100" : "border-rim text-zinc-500 hover:text-zinc-200")}
              >
                <Icon className="h-3 w-3" />
                {c === "all" ? "Todas" : CATEGORY_LABEL[c].split(" ")[0]}
                <span className="font-mono text-zinc-500">{n}</span>
              </button>
            );
          })}
        </div>
      </header>
      <ul className="scroll-thin min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {results.map((c) => (
          <li
            key={c.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("application/x-aetheron-part", c.id);
              e.dataTransfer.effectAllowed = "copy";
            }}
            className="group flex cursor-grab items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 hover:border-rim hover:bg-white/[0.03] active:cursor-grabbing"
          >
            <span className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: c.color }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs text-zinc-200">{c.name}</span>
              <span className="block truncate text-[10px] text-zinc-500">
                {c.family} · {c.manufacturer} · {c.pins.length} pinos
              </span>
            </span>
            <button type="button" onClick={() => onAdd(c.id)} className="rounded-md p-1 text-zinc-500 opacity-0 transition hover:bg-aether-500/20 hover:text-aether-200 group-hover:opacity-100 focus:opacity-100" aria-label={`Adicionar ${c.name}`}>
              <Plus className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
        {results.length === 0 && <li className="p-4 text-center text-xs text-zinc-500">Nenhum componente encontrado.</li>}
      </ul>
      <footer className="border-t border-rim/70 px-3 py-1.5 text-[10px] text-zinc-500">
        {total > results.length ? `Mostrando ${results.length} de ${total} — refine a busca.` : `${total} resultado(s). Arraste para a bancada.`}
      </footer>
    </section>
  );
}
