import type { ComponentDef } from "./types";

/** Bench footprint of a component and the position of each pin (relative to the part origin). */
export interface PinPoint {
  id: string;
  x: number;
  y: number;
  side: "top" | "bottom" | "left" | "right";
}

export interface Geometry {
  w: number;
  h: number;
  pins: PinPoint[];
}

export const GRID = 10;
/** Bench working area in layout units; the 3D scene maps 100 layout units to 1 world unit. */
export const WORLD = { w: 2400, h: 1600 };
const PITCH = 16;
const cache = new Map<string, Geometry>();

const BODY_HEIGHT: Record<ComponentDef["shape"], number> = {
  board: 120,
  module: 70,
  chip: 44,
  battery: 74,
  motor: 76,
  servo: 70,
  resistor: 24,
  capacitor: 44,
  led: 50,
  chassis: 200,
  profile: 20,
  wheel: 70,
};

export function geometryOf(def: ComponentDef): Geometry {
  const cached = cache.get(def.id);
  if (cached) return cached;

  let geometry: Geometry;
  if (def.size && def.pins.length === 0) {
    geometry = { w: def.size.w, h: def.size.h, pins: [] };
  } else if (def.shape === "resistor" && def.pins.length === 2) {
    geometry = { w: 96, h: 24, pins: [{ id: def.pins[0].id, x: 0, y: 12, side: "left" }, { id: def.pins[1].id, x: 96, y: 12, side: "right" }] };
  } else {
    const n = def.pins.length;
    const twoRows = n > 10;
    const perRow = twoRows ? Math.ceil(n / 2) : n;
    const w = Math.max(def.shape === "board" ? 180 : def.shape === "led" || def.shape === "capacitor" ? 56 : 96, perRow * PITCH + 24);
    const h = BODY_HEIGHT[def.shape];
    const pins: PinPoint[] = def.pins.map((p, i) => {
      const row = twoRows && i >= perRow ? 0 : 1; // second half on top, first half on the bottom edge
      const col = twoRows && i >= perRow ? i - perRow : i;
      const rowCount = twoRows && row === 0 ? n - perRow : perRow;
      const start = (w - (rowCount - 1) * PITCH) / 2;
      return { id: p.id, x: Math.round(start + col * PITCH), y: row === 1 ? h : 0, side: row === 1 ? "bottom" : "top" };
    });
    geometry = { w, h, pins };
  }
  cache.set(def.id, geometry);
  return geometry;
}

export const snap = (v: number) => Math.round(v / GRID) * GRID;

const SIDES: PinPoint["side"][] = ["top", "right", "bottom", "left"];

/** Absolute bench position of a pin, honouring the part rotation (clockwise, around the centre). */
export function placedPin(part: { x: number; y: number; rot?: number }, def: ComponentDef, pinId: string): PinPoint | null {
  const g = geometryOf(def);
  const p = g.pins.find((q) => q.id === pinId);
  if (!p) return null;
  const turns = (((part.rot ?? 0) / 90) % 4 + 4) % 4;
  let dx = p.x - g.w / 2;
  let dy = p.y - g.h / 2;
  for (let i = 0; i < turns; i++) [dx, dy] = [-dy, dx];
  const side = SIDES[(SIDES.indexOf(p.side) + turns) % 4];
  return { id: p.id, x: part.x + g.w / 2 + dx, y: part.y + g.h / 2 + dy, side };
}

/** Cubic Bézier between two pins, leaving each pin perpendicular to its edge. */
export function wirePath(a: { x: number; y: number; side: PinPoint["side"] }, b: { x: number; y: number; side: PinPoint["side"] }): string {
  const reach = Math.max(40, Math.min(160, Math.hypot(b.x - a.x, b.y - a.y) * 0.45));
  const out = (p: typeof a): [number, number] => {
    switch (p.side) {
      case "top":
        return [p.x, p.y - reach];
      case "bottom":
        return [p.x, p.y + reach];
      case "left":
        return [p.x - reach, p.y];
      case "right":
        return [p.x + reach, p.y];
    }
  };
  const [c1x, c1y] = out(a);
  const [c2x, c2y] = out(b);
  return `M ${a.x} ${a.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.x} ${b.y}`;
}
