"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { benchAudio } from "@/lib/robotics/audio";
import { COMPONENT_BY_ID } from "@/lib/robotics/catalog";
import { autoWireColor, type Analysis } from "@/lib/robotics/electrical";
import { geometryOf, snap, wirePath, type PinPoint } from "@/lib/robotics/geometry";
import type { PinRef, PlacedPart } from "@/lib/robotics/types";
import { useBench } from "@/lib/store/bench";
import { PartGlyph } from "./PartGlyph";

export const WORLD = { w: 2400, h: 1600 };
const MOUNT_SNAP_PX = 36;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  kind: "flame" | "smoke" | "spark" | "foam";
}

type Point = { x: number; y: number };

/** Snaps a part to the grid, or magnetically onto the nearest chassis mount (returns true when it clicked in). */
function snapPlacement(part: PlacedPart, x: number, y: number, parts: PlacedPart[]): { x: number; y: number; mounted: boolean } {
  const def = COMPONENT_BY_ID.get(part.defId);
  if (!def) return { x: snap(x), y: snap(y), mounted: false };
  const g = geometryOf(def);
  if (def.category !== "structure") {
    const cx = x + g.w / 2;
    const cy = y + g.h / 2;
    let best: { d: number; mx: number; my: number } | null = null;
    for (const other of parts) {
      if (other.uid === part.uid) continue;
      const od = COMPONENT_BY_ID.get(other.defId);
      if (od?.category !== "structure" || !od.mounts) continue;
      for (const m of od.mounts) {
        const mx = other.x + m.x;
        const my = other.y + m.y;
        const d = Math.hypot(mx - cx, my - cy);
        if (d < MOUNT_SNAP_PX && (!best || d < best.d)) best = { d, mx, my };
      }
    }
    if (best) return { x: Math.round(best.mx - g.w / 2), y: Math.round(best.my - g.h / 2), mounted: true };
  }
  return { x: snap(x), y: snap(y), mounted: false };
}

function Extinguisher({ spraying }: { spraying: boolean }) {
  return (
    <svg width="64" height="78" viewBox="0 0 64 78" className={spraying ? "translate-x-[1px]" : undefined} aria-hidden>
      <rect x="20" y="20" width="22" height="52" rx="9" fill="#dc2626" stroke="#7f1d1d" strokeWidth="2" />
      <rect x="20" y="34" width="22" height="12" fill="#fef2f2" opacity="0.9" />
      <text x="31" y="43" textAnchor="middle" fontSize="7" fontWeight="800" fill="#991b1b">
        CO₂
      </text>
      <rect x="26" y="10" width="10" height="12" rx="2" fill="#1f2937" />
      <path d="M36 14 L52 8 L54 12 L38 18 Z" fill="#111827" />
      <path d="M26 14 C 10 14, 6 30, 4 44" stroke="#111827" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      <rect x="1" y="42" width="7" height="10" rx="2" fill="#374151" />
    </svg>
  );
}

export function BenchCanvas({ analysis }: { analysis: Analysis }) {
  const parts = useBench((s) => s.parts);
  const wires = useBench((s) => s.wires);
  const selected = useBench((s) => s.selected);
  const phase = useBench((s) => s.phase);
  const incident = useBench((s) => s.incident);
  const fires = useBench((s) => s.fires);
  const addPart = useBench((s) => s.addPart);
  const movePart = useBench((s) => s.movePart);
  const addWire = useBench((s) => s.addWire);
  const select = useBench((s) => s.select);

  const svgRef = useRef<SVGSVGElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particles = useRef<Particle[]>([]);
  const cursorRef = useRef<Point>({ x: 0, y: 0 });
  const sprayingRef = useRef(false);

  const [drag, setDrag] = useState<{ uid: string; dx: number; dy: number } | null>(null);
  const [wiring, setWiring] = useState<{ from: PinRef; start: PinPoint } | null>(null);
  const [cursor, setCursor] = useState<Point>({ x: 0, y: 0 });
  const [spraying, setSpraying] = useState(false);

  const partById = useMemo(() => new Map(parts.map((p) => [p.uid, p])), [parts]);

  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    return rect ? { x: clientX - rect.left, y: clientY - rect.top } : { x: 0, y: 0 };
  }, []);

  const pinPoint = useCallback(
    (ref: PinRef): PinPoint | null => {
      const part = partById.get(ref.uid);
      const def = part && COMPONENT_BY_ID.get(part.defId);
      const p = def && geometryOf(def).pins.find((q) => q.id === ref.pinId);
      return part && p ? { ...p, x: part.x + p.x, y: part.y + p.y } : null;
    },
    [partById],
  );

  // Severity per part for the pulsing outline.
  const highlight = useMemo(() => {
    const m = new Map<string, "moderate" | "severe">();
    for (const h of analysis.hazards) for (const uid of h.parts) if (m.get(uid) !== "severe") m.set(uid, h.severity);
    return m;
  }, [analysis.hazards]);
  const faultyWires = useMemo(() => new Set([...analysis.hazards.filter((h) => h.severity === "severe").flatMap((h) => h.wires), ...(incident?.wires ?? [])]), [analysis.hazards, incident]);

  // ── Pointer interactions: drag parts, draw wires ──
  useEffect(() => {
    if (!drag && !wiring) return;
    const move = (e: PointerEvent) => {
      const p = toWorld(e.clientX, e.clientY);
      cursorRef.current = p;
      setCursor(p);
      if (drag) movePart(drag.uid, Math.max(0, Math.min(WORLD.w - 40, p.x - drag.dx)), Math.max(0, Math.min(WORLD.h - 40, p.y - drag.dy)));
    };
    const up = (e: PointerEvent) => {
      if (drag) {
        const state = useBench.getState();
        const part = state.parts.find((p) => p.uid === drag.uid);
        if (part) {
          const placed = snapPlacement(part, part.x, part.y, state.parts);
          movePart(part.uid, placed.x, placed.y);
          if (placed.mounted) benchAudio.click();
        }
        setDrag(null);
      }
      if (wiring) {
        const target = document.elementFromPoint(e.clientX, e.clientY);
        const pinEl = target?.closest("[data-pin]");
        const partEl = target?.closest("[data-part]");
        const to = pinEl && partEl ? { uid: partEl.getAttribute("data-part") ?? "", pinId: pinEl.getAttribute("data-pin") ?? "" } : null;
        if (to && to.uid && to.pinId && !(to.uid === wiring.from.uid && to.pinId === wiring.from.pinId)) {
          const state = useBench.getState();
          const pinDef = (ref: PinRef) => {
            const part = state.parts.find((p) => p.uid === ref.uid);
            return part ? COMPONENT_BY_ID.get(part.defId)?.pins.find((q) => q.id === ref.pinId) : undefined;
          };
          const color = state.wireColor === "auto" ? autoWireColor(pinDef(wiring.from), pinDef(to)) : state.wireColor;
          addWire(wiring.from, to, color);
          benchAudio.click();
        }
        setWiring(null);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [drag, wiring, toWorld, movePart, addWire]);

  const onPartPointerDown = (e: React.PointerEvent, part: PlacedPart) => {
    if (phase === "fire" || e.button !== 0) return;
    e.stopPropagation();
    const p = toWorld(e.clientX, e.clientY);
    const pinId = (e.target as Element).closest("[data-pin]")?.getAttribute("data-pin");
    if (pinId) {
      const start = pinPoint({ uid: part.uid, pinId });
      if (start) {
        cursorRef.current = p;
        setCursor(p);
        setWiring({ from: { uid: part.uid, pinId }, start });
      }
      return;
    }
    select({ type: "part", id: part.uid });
    setDrag({ uid: part.uid, dx: p.x - part.x, dy: p.y - part.y });
  };

  const onDrop = (e: React.DragEvent) => {
    const defId = e.dataTransfer.getData("application/x-aetheron-part");
    const def = COMPONENT_BY_ID.get(defId);
    if (!def) return;
    e.preventDefault();
    const p = toWorld(e.clientX, e.clientY);
    const g = geometryOf(def);
    const id = addPart(defId, p.x - g.w / 2, p.y - g.h / 2);
    const state = useBench.getState();
    const part = state.parts.find((q) => q.uid === id);
    if (part) {
      const placed = snapPlacement(part, part.x, part.y, state.parts);
      movePart(id, placed.x, placed.y);
      if (placed.mounted) benchAudio.click();
    }
  };

  // ── Particles: sparks during the countdown, fire + smoke, extinguisher foam ──
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let raf = 0;
    let last = performance.now();
    const rand = (a: number, b: number) => a + Math.random() * (b - a);

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const state = useBench.getState();
      const list = particles.current;
      const centers = (uids: string[]) =>
        uids.flatMap((uid) => {
          const part = state.parts.find((p) => p.uid === uid);
          const def = part && COMPONENT_BY_ID.get(part.defId);
          if (!part || !def) return [];
          const g = geometryOf(def);
          return [{ x: part.x + g.w / 2, y: part.y + g.h / 2, w: g.w, h: g.h }];
        });

      if (state.phase === "countdown" && state.incident) {
        const urgency = 1 + (10 - state.countdown) / 4;
        for (const c of centers(state.incident.parts)) {
          if (Math.random() < 0.35 * urgency) {
            for (let i = 0; i < 4; i++) list.push({ x: c.x + rand(-c.w / 2, c.w / 2), y: c.y + rand(-c.h / 2, c.h / 2), vx: rand(-220, 220), vy: rand(-260, 40), life: 0, max: rand(0.15, 0.4), size: rand(1, 2.4), kind: "spark" });
          }
          if (state.countdown <= 4 && Math.random() < 0.25) list.push({ x: c.x + rand(-c.w / 3, c.w / 3), y: c.y, vx: rand(-8, 8), vy: rand(-30, -18), life: 0, max: rand(1.5, 2.5), size: rand(10, 18), kind: "smoke" });
        }
      }

      if (state.phase === "fire") {
        for (const f of state.fires) {
          if (f.intensity <= 0) continue;
          const part = state.parts.find((p) => p.uid === f.uid);
          const def = part && COMPONENT_BY_ID.get(part.defId);
          const w = def ? geometryOf(def).w : 80;
          const n = Math.ceil(f.intensity * 7);
          for (let i = 0; i < n; i++) list.push({ x: f.x + rand(-w / 2.6, w / 2.6), y: f.y + rand(-6, 14), vx: rand(-14, 14), vy: rand(-150, -70) * (0.6 + f.intensity * 0.6), life: 0, max: rand(0.45, 0.95), size: rand(9, 22) * (0.5 + f.intensity * 0.6), kind: "flame" });
          if (Math.random() < 0.7 * f.intensity) list.push({ x: f.x + rand(-w / 3, w / 3), y: f.y - 30, vx: rand(-12, 12), vy: rand(-45, -25), life: 0, max: rand(2.2, 3.4), size: rand(16, 30), kind: "smoke" });
          if (Math.random() < 0.15 * f.intensity) list.push({ x: f.x + rand(-w / 3, w / 3), y: f.y, vx: rand(-160, 160), vy: rand(-240, -80), life: 0, max: rand(0.2, 0.45), size: 1.6, kind: "spark" });
        }
        if (sprayingRef.current) {
          const nozzle = { x: cursorRef.current.x - 26, y: cursorRef.current.y + 20 };
          for (let i = 0; i < 14; i++) {
            const angle = rand(1.2, 1.95);
            const speed = rand(260, 420);
            list.push({ x: nozzle.x, y: nozzle.y, vx: Math.cos(angle) * speed - 40, vy: Math.sin(angle) * speed, life: 0, max: rand(0.35, 0.6), size: rand(3, 7), kind: "foam" });
          }
          const remaining = state.spray(nozzle.x, nozzle.y + 40, dt);
          if (state.fires.length > 0 && remaining <= 0.01) {
            sprayingRef.current = false;
            setSpraying(false);
            benchAudio.stopSpray();
            benchAudio.stopAlarm();
            benchAudio.extinguished();
            state.finishFire();
          }
        }
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Fire glow under the flames.
      if (state.phase === "fire") {
        ctx.globalCompositeOperation = "lighter";
        for (const f of state.fires) {
          if (f.intensity <= 0) continue;
          const r = 110 * f.intensity;
          const glow = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
          glow.addColorStop(0, `rgba(255,120,30,${0.45 * f.intensity})`);
          glow.addColorStop(1, "rgba(255,60,0,0)");
          ctx.fillStyle = glow;
          ctx.fillRect(f.x - r, f.y - r, r * 2, r * 2);
        }
      }

      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.life += dt;
        if (p.life >= p.max) {
          list.splice(i, 1);
          continue;
        }
        const t = p.life / p.max;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === "spark" || p.kind === "foam") p.vy += 600 * dt;
        if (p.kind === "smoke") p.size += 14 * dt;

        if (p.kind === "smoke") {
          ctx.globalCompositeOperation = "source-over";
          ctx.fillStyle = `rgba(${40 + t * 30},${40 + t * 30},${44 + t * 30},${0.55 * (1 - t)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === "flame") {
          ctx.globalCompositeOperation = "lighter";
          const color = t < 0.25 ? "255,240,170" : t < 0.55 ? "255,170,40" : t < 0.8 ? "255,80,20" : "120,40,20";
          ctx.fillStyle = `rgba(${color},${0.85 * (1 - t)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1 - t * 0.6), 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === "spark") {
          ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = `rgba(255,${230 - t * 120},${150 - t * 150},${1 - t})`;
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
          ctx.stroke();
        } else {
          ctx.globalCompositeOperation = "source-over";
          ctx.fillStyle = `rgba(248,250,252,${0.9 * (1 - t * 0.7)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1 + t), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalCompositeOperation = "source-over";
      if (list.length > 2500) list.splice(0, list.length - 2500);

      const active = state.phase === "countdown" || state.phase === "fire" || list.length > 0;
      raf = active ? requestAnimationFrame(frame) : 0;
    };

    if (phase === "countdown" || phase === "fire" || particles.current.length > 0) raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  // Release the spray if the pointer is let go anywhere on the page.
  useEffect(() => {
    if (!spraying) return;
    const stop = () => {
      sprayingRef.current = false;
      setSpraying(false);
      benchAudio.stopSpray();
    };
    window.addEventListener("pointerup", stop);
    return () => window.removeEventListener("pointerup", stop);
  }, [spraying]);

  // Layers: chassis/structures → wires → components (so pins always stay clickable above wires).
  const structures = useMemo(() => parts.filter((p) => COMPONENT_BY_ID.get(p.defId)?.category === "structure"), [parts]);
  const components = useMemo(() => parts.filter((p) => COMPONENT_BY_ID.get(p.defId)?.category !== "structure"), [parts]);

  const renderPart = (part: PlacedPart) => {
    const def = COMPONENT_BY_ID.get(part.defId);
    if (!def) return null;
    const isSelected = selected?.type === "part" && selected.id === part.uid;
    const hl = highlight.get(part.uid) ?? (isSelected ? "selected" : "none");
    return (
      <g key={part.uid} data-part={part.uid} transform={`translate(${part.x} ${part.y})`} onPointerDown={(e) => onPartPointerDown(e, part)} className={drag?.uid === part.uid ? "cursor-grabbing" : "cursor-grab"}>
        <PartGlyph def={def} damaged={part.damaged} powered={analysis.powered.has(part.uid)} highlight={hl} activePin={wiring?.from.uid === part.uid ? wiring.from.pinId : null} />
      </g>
    );
  };

  return (
    <div
      className="relative"
      style={{ width: WORLD.w, height: WORLD.h }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-aetheron-part")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={onDrop}
    >
      <svg ref={svgRef} width={WORLD.w} height={WORLD.h} className="absolute inset-0 select-none" onPointerDown={() => select(null)}>
        <defs>
          <pattern id="bench-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill="#ffffff" opacity="0.07" />
          </pattern>
          <radialGradient id="char">
            <stop offset="0" stopColor="#000" stopOpacity="0.9" />
            <stop offset="1" stopColor="#3f1d0b" stopOpacity="0.6" />
          </radialGradient>
        </defs>
        <rect width={WORLD.w} height={WORLD.h} fill="url(#bench-grid)" />

        {structures.map(renderPart)}

        {wires.map((w) => {
          const a = pinPoint(w.from);
          const b = pinPoint(w.to);
          if (!a || !b) return null;
          const d = wirePath(a, b);
          const isSelected = selected?.type === "wire" && selected.id === w.id;
          const faulty = faultyWires.has(w.id);
          return (
            <g
              key={w.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                select({ type: "wire", id: w.id });
              }}
              className="cursor-pointer"
            >
              <path d={d} stroke="transparent" strokeWidth={14} fill="none" />
              <path d={d} stroke={isSelected ? "#c4b5fd" : "#e4e4e7"} strokeOpacity={isSelected ? 0.9 : 0.28} strokeWidth={isSelected ? 7 : 5.5} fill="none" strokeLinecap="round" />
              <path d={d} stroke={w.color} strokeWidth={3.2} fill="none" strokeLinecap="round" />
              {faulty && <path d={d} stroke="#ef4444" strokeWidth={3.2} fill="none" strokeDasharray="6 8" className="animate-[dash_0.6s_linear_infinite]" />}
            </g>
          );
        })}

        {components.map(renderPart)}

        {wiring && (
          <path
            d={wirePath(wiring.start, { x: cursor.x, y: cursor.y, side: cursor.y > wiring.start.y ? "top" : "bottom" })}
            stroke="#a78bfa"
            strokeWidth={2.5}
            strokeDasharray="5 5"
            fill="none"
            className="pointer-events-none"
          />
        )}
      </svg>

      <canvas ref={canvasRef} width={WORLD.w} height={WORLD.h} className="pointer-events-none absolute inset-0" />

      {phase === "fire" && fires.length > 0 && (
        <div
          className="absolute inset-0 z-10 cursor-none touch-none"
          onPointerMove={(e) => {
            const p = toWorld(e.clientX, e.clientY);
            cursorRef.current = p;
            setCursor(p);
          }}
          onPointerDown={(e) => {
            const p = toWorld(e.clientX, e.clientY);
            cursorRef.current = p;
            setCursor(p);
            sprayingRef.current = true;
            setSpraying(true);
            benchAudio.startSpray();
          }}
        >
          <div className="pointer-events-none absolute" style={{ left: cursor.x - 30, top: cursor.y - 40 }}>
            <Extinguisher spraying={spraying} />
            {!spraying && <span className="absolute left-14 top-2 whitespace-nowrap rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-red-200">Clique e segure sobre as chamas</span>}
          </div>
        </div>
      )}
    </div>
  );
}
