import { COMPONENT_BY_ID } from "./catalog";
import type { ComponentDef, Hazard, PinDef, PlacedPart, Wire } from "./types";

/**
 * Motor de segurança elétrica da bancada.
 *
 * 1. Monta as redes (nets) unindo pinos ligados por fios (union-find).
 * 2. Em cada rede, identifica fontes (power_out), referências (ground), consumidores e sinais.
 * 3. Aplica as regras:
 *    GRAVE     curto VCC↔GND · polaridade invertida · fontes de tensões muito diferentes em paralelo ·
 *              sobretensão extrema (≥1,5× o máximo ou +6 V) · sinal com ≥2× a tensão tolerada
 *    MODERADO  incompatibilidade de nível lógico (ex.: 5 V num GPIO de 3,3 V) · sobretensão leve ·
 *              sobrecarga da fonte · motor ligado direto num GPIO
 * Peças queimadas não conduzem: ficam fora da análise até serem substituídas.
 */

export interface NetPin {
  uid: string;
  pin: PinDef;
  def: ComponentDef;
}

export interface Net {
  id: number;
  pins: NetPin[];
  wires: string[];
  /** Highest source voltage on the net, if any. */
  volts: number | null;
}

export interface Analysis {
  nets: Net[];
  hazards: Hazard[];
  /** Parts with at least one supply input fed by a source. */
  powered: Set<string>;
  labels: Map<string, string>;
  /** Electrical level of every pin (V), when determinable: rails, grounds, driven signals. */
  pinVolts: (uid: string, pinId: string) => number | null;
  netOfPin: (uid: string, pinId: string) => Net | null;
}

const key = (uid: string, pinId: string) => `${uid}::${pinId}`;
const fmtV = (v: number) => `${Number.isInteger(v) ? v : v.toFixed(1)} V`;

/** Short instance labels: "ESP32-DevKitC #1". */
export function partLabels(parts: PlacedPart[]): Map<string, string> {
  const counters = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const p of parts) {
    const def = COMPONENT_BY_ID.get(p.defId);
    if (!def) continue;
    const short = def.name.replace(/\s*\(.*?\)\s*/g, " ").trim().split(" ").slice(0, 3).join(" ");
    const n = (counters.get(short) ?? 0) + 1;
    counters.set(short, n);
    labels.set(p.uid, `${short} #${n}`);
  }
  return labels;
}

export function analyzeCircuit(parts: PlacedPart[], wires: Wire[]): Analysis {
  const labels = partLabels(parts);
  const live = new Map(parts.filter((p) => !p.damaged).map((p) => [p.uid, p]));
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let root = k;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    let cur = k;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur) ?? root;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const ensure = (k: string) => {
    if (!parent.has(k)) parent.set(k, k);
  };

  const liveWires = wires.filter((w) => live.has(w.from.uid) && live.has(w.to.uid));
  for (const w of liveWires) {
    const a = key(w.from.uid, w.from.pinId);
    const b = key(w.to.uid, w.to.pinId);
    ensure(a);
    ensure(b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }

  // Group pins and wires by root.
  const groups = new Map<string, { pins: NetPin[]; wires: string[] }>();
  for (const k of parent.keys()) {
    const [uid, pinId] = k.split("::");
    const part = live.get(uid);
    const def = part && COMPONENT_BY_ID.get(part.defId);
    const pin = def?.pins.find((p) => p.id === pinId);
    if (!def || !pin) continue;
    const root = find(k);
    const g = groups.get(root) ?? { pins: [], wires: [] };
    g.pins.push({ uid, pin, def });
    groups.set(root, g);
  }
  for (const w of liveWires) groups.get(find(key(w.from.uid, w.from.pinId)))?.wires.push(w.id);

  const nets: Net[] = [];
  let id = 0;
  for (const g of groups.values()) {
    const sources = g.pins.filter((p) => p.pin.kind === "power_out");
    nets.push({ id: id++, pins: g.pins, wires: g.wires, volts: sources.length ? Math.max(...sources.map((s) => s.pin.volts ?? 0)) : null });
  }

  const netOf = new Map<string, Net>();
  const pinAt = new Map<string, NetPin>();
  for (const n of nets) {
    for (const p of n.pins) {
      netOf.set(key(p.uid, p.pin.id), n);
      pinAt.set(key(p.uid, p.pin.id), p);
    }
  }
  const wireById = new Map(liveWires.map((w) => [w.id, w]));
  /** Wires of a net whose two ends match the predicate (the wires that actually close a fault). */
  const culprits = (n: Net, match: (a: NetPin, b: NetPin) => boolean): string[] => {
    const hits = n.wires.filter((id) => {
      const w = wireById.get(id);
      const a = w && pinAt.get(key(w.from.uid, w.from.pinId));
      const b = w && pinAt.get(key(w.to.uid, w.to.pinId));
      return !!a && !!b && (match(a, b) || match(b, a));
    });
    return hits.length > 0 ? hits : n.wires;
  };

  // Supply voltage reaching each part (through its power_in pins).
  const supplyOf = new Map<string, number>();
  const powered = new Set<string>();
  for (const n of nets) {
    if (n.volts === null) continue;
    for (const p of n.pins) {
      if (p.pin.kind !== "power_in") continue;
      powered.add(p.uid);
      supplyOf.set(p.uid, Math.max(supplyOf.get(p.uid) ?? 0, n.volts));
    }
  }

  // Microcontroller boards sit on USB in the bench: always powered.
  for (const [uid, part] of live) if (COMPONENT_BY_ID.get(part.defId)?.category === "mcu") powered.add(uid);

  const hazards = new Map<string, Hazard>();
  const name = (p: NetPin) => `${labels.get(p.uid) ?? p.def.name}.${p.pin.label}`;
  const push = (rule: string, severity: Hazard["severity"], title: string, message: string, pins: NetPin[], wireIds: string[]) => {
    const hid = `${rule}:${pins.map((p) => key(p.uid, p.pin.id)).sort().join("|")}`;
    const existing = hazards.get(hid);
    if (existing && existing.severity === "severe") return;
    hazards.set(hid, { id: hid, severity, title, message, parts: [...new Set(pins.map((p) => p.uid))], wires: [...new Set(wireIds)] });
  };

  // ── Reverse polarity (checked first so the generic short does not hide it) ──
  const reversed = new Set<string>();
  for (const [uid] of live) {
    const def = COMPONENT_BY_ID.get(live.get(uid)?.defId ?? "");
    if (!def) continue;
    const ins = def.pins.filter((p) => p.kind === "power_in").map((p) => netOf.get(key(uid, p.id)));
    const grounds = def.pins.filter((p) => p.kind === "ground").map((p) => netOf.get(key(uid, p.id)));
    const inOnGround = ins.find((n) => n && n.volts === null && n.pins.some((q) => q.pin.kind === "ground" && q.uid !== uid));
    const groundOnSupply = grounds.find((n) => n && n.volts !== null);
    if (inOnGround && groundOnSupply) {
      reversed.add(uid);
      const involved = [...inOnGround.pins, ...groundOnSupply.pins.filter((q) => q.pin.kind === "power_out" || q.uid === uid)];
      const touchesVictim = (a: NetPin) => a.uid === uid;
      push("polarity", "severe", "Polaridade invertida", `${labels.get(uid)} recebe ${fmtV(groundOnSupply.volts ?? 0)} no terminal negativo e GND no positivo.`, involved, [
        ...culprits(inOnGround, (a) => touchesVictim(a) && a.pin.kind === "power_in"),
        ...culprits(groundOnSupply, (a) => touchesVictim(a) && a.pin.kind === "ground"),
      ]);
    }
  }

  for (const n of nets) {
    const sources = n.pins.filter((p) => p.pin.kind === "power_out");
    const grounds = n.pins.filter((p) => p.pin.kind === "ground" && !reversed.has(p.uid));
    const loads = n.pins.filter((p) => p.pin.kind === "power_in");
    const signals = n.pins.filter((p) => p.pin.kind === "signal" || p.pin.kind === "analog");
    const motors = n.pins.filter((p) => p.pin.kind === "motor");

    // 1) Direct short: a supply rail tied to ground.
    if (sources.length > 0 && grounds.length > 0) {
      const s = sources[0];
      const g = grounds.find((q) => q.uid !== s.uid) ?? grounds[0];
      push("short", "severe", "Curto-circuito direto", `${name(s)} (${fmtV(s.pin.volts ?? 0)}) está ligado direto ao ${name(g)}.`, [...sources, ...grounds], culprits(n, (a, b) => a.pin.kind === "power_out" && b.pin.kind === "ground"));
      continue;
    }

    // 2) Sources at different voltages fighting each other.
    if (sources.length > 1) {
      const sorted = [...sources].sort((a, b) => (b.pin.volts ?? 0) - (a.pin.volts ?? 0));
      const hi = sorted[0];
      const lo = sorted[sorted.length - 1];
      const diff = (hi.pin.volts ?? 0) - (lo.pin.volts ?? 0);
      if (diff >= 0.5) {
        push("parallel", diff >= 1.5 ? "severe" : "moderate", "Fontes em paralelo", `${name(hi)} (${fmtV(hi.pin.volts ?? 0)}) está ligado a ${name(lo)} (${fmtV(lo.pin.volts ?? 0)}).`, [hi, lo], culprits(n, (a, b) => a.pin.kind === "power_out" && b.pin.kind === "power_out"));
      }
    }

    const volts = n.volts;
    if (volts !== null) {
      // 3) Over-voltage on supply inputs.
      for (const l of loads) {
        const max = l.pin.maxVolts ?? Infinity;
        if (volts <= max + 0.05) continue;
        const extreme = volts >= max * 1.5 || volts - max >= 6;
        push("overvolt", extreme ? "severe" : "moderate", extreme ? "Sobretensão extrema" : "Sobretensão", `${name(l)} suporta até ${fmtV(max)} e recebe ${fmtV(volts)} de ${name(sources[0])}.`, [l, sources[0]], culprits(n, (a) => a.uid === l.uid && a.pin.id === l.pin.id));
      }
      // 3b) A logic pin wired straight to a supply rail.
      for (const s of signals) {
        const max = s.pin.maxVolts ?? Infinity;
        if (volts <= max + 0.05) continue;
        const severe = volts >= max * 2;
        push("rail-on-pin", severe ? "severe" : "moderate", severe ? "Sobretensão extrema em pino" : "Tensão acima do limite do pino", `Incompatibilidade de tensão detectada entre ${name(sources[0])} (${fmtV(volts)}) e ${name(s)} (máx. ${fmtV(max)}).`, [sources[0], s], culprits(n, (a) => a.uid === s.uid && a.pin.id === s.pin.id));
      }
      // 6) Supply overload.
      const capacity = sources.reduce((sum, s) => sum + (s.pin.maxCurrentMa ?? Infinity), 0);
      const draw = loads.reduce((sum, l) => sum + (l.pin.drawMa ?? 0), 0);
      if (draw > capacity) {
        push("overload", "moderate", "Sobrecarga da fonte", `${name(sources[0])} fornece até ${capacity} mA, mas a rede consome ≈${Math.round(draw)} mA.`, [sources[0], ...loads], n.wires);
      }
    } else if (signals.length > 1) {
      // 4) Logic-level mismatch between devices on the same signal net.
      const levelOf = (p: NetPin): number | undefined => (p.pin.followsSupply ? supplyOf.get(p.uid) : p.pin.volts);
      const drivers = signals.map((p) => ({ p, level: levelOf(p) })).filter((x): x is { p: NetPin; level: number } => x.level !== undefined);
      if (drivers.length > 0) {
        const top = drivers.reduce((a, b) => (b.level > a.level ? b : a));
        for (const v of signals) {
          if (v.uid === top.p.uid) continue;
          const max = v.pin.maxVolts ?? Infinity;
          if (top.level <= max + 0.05) continue;
          const severe = top.level >= max * 2;
          push("level", severe ? "severe" : "moderate", "Incompatibilidade de nível lógico", `Incompatibilidade de tensão detectada entre ${name(top.p)} (${fmtV(top.level)}) e ${name(v)} (máx. ${fmtV(max)}).`, [top.p, v], culprits(n, (a) => a.uid === v.uid && a.pin.id === v.pin.id));
        }
      }
    }

    // 7) Motor driven straight from a microcontroller pin.
    if (motors.length > 0) {
      const gpio = signals.find((s) => s.def.category === "mcu");
      if (gpio) push("motor-gpio", "moderate", "Motor ligado direto no GPIO", `${name(motors[0])} puxa centenas de mA e está ligado a ${name(gpio)} (máx. ~20–40 mA). Use um driver/ponte H.`, [motors[0], gpio], n.wires);
    }
  }

  const ordered = [...hazards.values()].sort((a, b) => (a.severity === b.severity ? a.id.localeCompare(b.id) : a.severity === "severe" ? -1 : 1));

  // Pin levels for instruments: rails and grounds are known; signal nets take their driver's level.
  const netLevel = new Map<Net, number | null>();
  for (const n of nets) {
    if (n.volts !== null) netLevel.set(n, n.volts);
    else if (n.pins.some((p) => p.pin.kind === "ground")) netLevel.set(n, 0);
    else {
      const levels = n.pins
        .filter((p) => p.pin.kind === "signal" || p.pin.kind === "analog")
        .map((p) => (p.pin.followsSupply ? supplyOf.get(p.uid) : powered.has(p.uid) ? p.pin.volts : undefined))
        .filter((v): v is number => v !== undefined);
      netLevel.set(n, levels.length ? Math.max(...levels) : null);
    }
  }
  const pinVolts = (uid: string, pinId: string): number | null => {
    const part = parts.find((p) => p.uid === uid);
    if (!part || part.damaged) return part ? 0 : null;
    const net = netOf.get(key(uid, pinId));
    if (net) return netLevel.get(net) ?? null;
    // Unwired pin: only sources and grounds have an intrinsic level (e.g. probing a bare battery).
    const pin = COMPONENT_BY_ID.get(part.defId)?.pins.find((p) => p.id === pinId);
    if (pin?.kind === "power_out") return pin.volts ?? null;
    if (pin?.kind === "ground") return 0;
    if (pin?.kind === "signal" && powered.has(uid)) return pin.followsSupply ? (supplyOf.get(uid) ?? null) : (pin.volts ?? null);
    return null;
  };
  const netOfPin = (uid: string, pinId: string) => netOf.get(key(uid, pinId)) ?? null;

  return { nets, hazards: ordered, powered, labels, pinVolts, netOfPin };
}

/** Wire colour by electrical role: VCC red, GND black, I2C blue, SPI purple, UART/1-Wire/CAN green, other signals yellow. */
export function autoWireColor(a: PinDef | undefined, b: PinDef | undefined): string {
  const kinds = [a?.kind, b?.kind];
  if (kinds.includes("ground")) return "#18181b";
  if (kinds.includes("power_out") || kinds.includes("power_in")) return "#ef4444";
  if (kinds.includes("motor")) return "#f97316";
  const bus = a?.bus ?? b?.bus;
  if (bus?.startsWith("i2c")) return "#3b82f6";
  if (bus?.startsWith("spi")) return "#a855f7";
  if (bus && /uart|onewire|can|rs485/.test(bus)) return "#22c55e";
  return "#eab308";
}
