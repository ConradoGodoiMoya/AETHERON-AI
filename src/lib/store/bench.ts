"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Hazard, PinRef, PlacedPart, Wire } from "@/lib/robotics/types";

/**
 * Estado da Bancada de Robótica: peças, fios, seleção e o ciclo de vida de um incidente elétrico
 *   idle → countdown (curto grave, 10 s) → fire (componentes queimando) → extinguished → idle
 * Um curto resolvido durante a contagem volta para idle sem queimar nada.
 */

export type HazardPhase = "idle" | "countdown" | "fire" | "extinguished";

export interface Fire {
  uid: string;
  x: number;
  y: number;
  /** 1 = fully burning, 0 = out. */
  intensity: number;
}

export type BenchTool = "select" | "meter" | "scope";
export type MeterMode = "V" | "mA" | "continuity";
export type BenchView = "2d" | "3d";

export interface Toast {
  id: string;
  title: string;
  message: string;
  tone: "warn" | "ok";
}

interface BenchState {
  parts: PlacedPart[];
  wires: Wire[];
  selected: { type: "part" | "wire"; id: string } | null;
  wireColor: string;
  muted: boolean;
  view: BenchView;
  tool: BenchTool;
  meterMode: MeterMode;
  probes: { red: PinRef | null; black: PinRef | null };
  scopeProbe: PinRef | null;

  phase: HazardPhase;
  countdown: number;
  incident: Hazard | null;
  fires: Fire[];
  toasts: Toast[];

  addPart: (defId: string, x: number, y: number) => string;
  movePart: (uid: string, x: number, y: number) => void;
  rotatePart: (uid: string) => void;
  setView: (view: BenchView) => void;
  setTool: (tool: BenchTool) => void;
  setMeterMode: (mode: MeterMode) => void;
  /** Pin clicked with an instrument tool: places the next multimeter probe or the scope probe. */
  probePin: (ref: PinRef) => void;
  addWire: (from: PinRef, to: PinRef, color: string) => void;
  select: (selection: BenchState["selected"]) => void;
  removeSelected: () => void;
  setWireColor: (color: string) => void;
  setMuted: (muted: boolean) => void;
  clear: () => void;
  loadDemo: (parts: PlacedPart[], wires: Wire[]) => void;

  startCountdown: (incident: Hazard) => void;
  tick: () => void;
  abortCountdown: () => void;
  ignite: (fires: Fire[]) => void;
  spray: (x: number, y: number, dt: number) => number;
  finishFire: () => void;
  replaceBurnt: () => void;
  pushToast: (toast: Toast) => void;
  dismissToast: (id: string) => void;
}

const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export const useBench = create<BenchState>()(
  persist(
    (set, get) => ({
      parts: [],
      wires: [],
      selected: null,
      wireColor: "auto",
      muted: false,
      view: "2d",
      tool: "select",
      meterMode: "V",
      probes: { red: null, black: null },
      scopeProbe: null,
      phase: "idle",
      countdown: 10,
      incident: null,
      fires: [],
      toasts: [],

      addPart: (defId, x, y) => {
        const id = uid();
        set((s) => ({ parts: [...s.parts, { uid: id, defId, x, y, damaged: false }], selected: { type: "part", id } }));
        return id;
      },
      movePart: (id, x, y) => set((s) => ({ parts: s.parts.map((p) => (p.uid === id ? { ...p, x, y } : p)) })),
      rotatePart: (id) => set((s) => ({ parts: s.parts.map((p) => (p.uid === id ? { ...p, rot: ((p.rot ?? 0) + 90) % 360 } : p)) })),
      setView: (view) => set({ view }),
      setTool: (tool) => set({ tool }),
      setMeterMode: (meterMode) => set({ meterMode }),
      probePin: (ref) =>
        set((s) => {
          if (s.tool === "scope") return { scopeProbe: ref };
          // Red first, then black; a third click starts over with red.
          if (!s.probes.red || s.probes.black) return { probes: { red: ref, black: null } };
          return { probes: { red: s.probes.red, black: ref } };
        }),
      addWire: (from, to, color) => {
        if (from.uid === to.uid && from.pinId === to.pinId) return;
        const exists = get().wires.some(
          (w) => (w.from.uid === from.uid && w.from.pinId === from.pinId && w.to.uid === to.uid && w.to.pinId === to.pinId) || (w.from.uid === to.uid && w.from.pinId === to.pinId && w.to.uid === from.uid && w.to.pinId === from.pinId),
        );
        if (!exists) set((s) => ({ wires: [...s.wires, { id: uid(), from, to, color }] }));
      },
      select: (selected) => set({ selected }),
      removeSelected: () => {
        const sel = get().selected;
        if (!sel) return;
        if (sel.type === "wire") set((s) => ({ wires: s.wires.filter((w) => w.id !== sel.id), selected: null }));
        else
          set((s) => ({
            parts: s.parts.filter((p) => p.uid !== sel.id),
            wires: s.wires.filter((w) => w.from.uid !== sel.id && w.to.uid !== sel.id),
            probes: { red: s.probes.red?.uid === sel.id ? null : s.probes.red, black: s.probes.black?.uid === sel.id ? null : s.probes.black },
            scopeProbe: s.scopeProbe?.uid === sel.id ? null : s.scopeProbe,
            selected: null,
          }));
      },
      setWireColor: (wireColor) => set({ wireColor }),
      setMuted: (muted) => set({ muted }),
      clear: () => set({ parts: [], wires: [], selected: null, phase: "idle", incident: null, fires: [], countdown: 10, probes: { red: null, black: null }, scopeProbe: null }),
      loadDemo: (parts, wires) => set({ parts, wires, selected: null, phase: "idle", incident: null, fires: [], countdown: 10, probes: { red: null, black: null }, scopeProbe: null }),

      startCountdown: (incident) => set({ phase: "countdown", countdown: 10, incident }),
      tick: () => set((s) => ({ countdown: Math.max(0, s.countdown - 1) })),
      abortCountdown: () => set({ phase: "idle", countdown: 10, incident: null }),
      ignite: (fires) =>
        set((s) => {
          const burning = new Set(fires.map((f) => f.uid));
          return { phase: "fire", fires, parts: s.parts.map((p) => (burning.has(p.uid) ? { ...p, damaged: true } : p)) };
        }),
      spray: (x, y, dt) => {
        let remaining = 0;
        set((s) => {
          const fires = s.fires.map((f) => {
            const d = Math.hypot(f.x - x, f.y - y);
            // Foam is effective within ~110 px; closer = faster (≈3 s of direct spray per fire).
            const rate = d < 110 ? (1 - d / 150) * 0.5 : 0;
            const intensity = Math.max(0, f.intensity - rate * dt);
            remaining += intensity;
            return { ...f, intensity };
          });
          return { fires };
        });
        return remaining;
      },
      finishFire: () => set({ phase: "extinguished", fires: [] }),
      replaceBurnt: () =>
        set((s) => {
          const faulty = new Set(s.incident?.wires ?? []);
          return { phase: "idle", incident: null, countdown: 10, parts: s.parts.map((p) => ({ ...p, damaged: false })), wires: s.wires.filter((w) => !faulty.has(w.id)) };
        }),
      pushToast: (toast) => set((s) => ({ toasts: [...s.toasts.filter((t) => t.id !== toast.id), toast].slice(-4) })),
      dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name: "aetheron-bench-v1",
      storage: createJSONStorage(() => localStorage),
      // The incident lifecycle is never restored: a reload starts calm, with burnt parts still burnt.
      partialize: (s) => ({ parts: s.parts, wires: s.wires, wireColor: s.wireColor, muted: s.muted, view: s.view, meterMode: s.meterMode }),
    },
  ),
);
