import { COMPONENT_BY_ID } from "./catalog";
import type { Analysis } from "./electrical";
import type { PinDef, PinRef, PlacedPart } from "./types";

/**
 * Instrumentos de bancada.
 *  Multímetro    VDC entre as pontas, corrente estimada da rede (mA) e continuidade (com bipe;
 *                mostra o valor de um resistor quando as pontas estão nos dois terminais dele).
 *  Osciloscópio  forma de onda sintetizada a partir do que o pino carrega: PWM (servo/motor),
 *                I2C com o endereço real do dispositivo, SPI, UART, 1-Wire, DC com ripple, analógico.
 */

export type MeterMode = "V" | "mA" | "continuity";

export interface MeterReading {
  value: string;
  unit: string;
  detail: string;
  continuity: boolean;
}

const fmt = (v: number, digits = 2) => (Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(digits));

function pinDef(parts: PlacedPart[], ref: PinRef): { pin: PinDef; part: PlacedPart } | null {
  const part = parts.find((p) => p.uid === ref.uid);
  const pin = part && COMPONENT_BY_ID.get(part.defId)?.pins.find((p) => p.id === ref.pinId);
  return part && pin ? { pin, part } : null;
}

const refLabel = (a: Analysis, parts: PlacedPart[], ref: PinRef) => `${a.labels.get(ref.uid) ?? "?"}.${pinDef(parts, ref)?.pin.label ?? ref.pinId}`;

export function measure(analysis: Analysis, parts: PlacedPart[], probes: { red: PinRef | null; black: PinRef | null }, mode: MeterMode): MeterReading {
  const { red, black } = probes;
  if (!red) return { value: "----", unit: mode === "V" ? "VDC" : mode === "mA" ? "mA" : "Ω", detail: "Clique em um pino para a ponta vermelha.", continuity: false };

  if (mode === "mA") {
    const net = analysis.netOfPin(red.uid, red.pinId);
    if (!net || net.volts === null) return { value: "0.00", unit: "mA", detail: `${refLabel(analysis, parts, red)}: sem fonte nesta rede.`, continuity: false };
    const draw = net.pins.filter((p) => p.pin.kind === "power_in").reduce((s, p) => s + (p.pin.drawMa ?? 0), 0);
    return { value: fmt(draw, 1), unit: "mA", detail: `Consumo estimado da rede ${fmt(net.volts, 1)} V (${net.pins.filter((p) => p.pin.kind === "power_in").length} carga(s)).`, continuity: false };
  }

  if (!black) return { value: "----", unit: mode === "V" ? "VDC" : "Ω", detail: `Vermelha em ${refLabel(analysis, parts, red)}. Agora clique no pino da ponta preta.`, continuity: false };
  const pair = `${refLabel(analysis, parts, red)} → ${refLabel(analysis, parts, black)}`;

  if (mode === "continuity") {
    const same = (red.uid === black.uid && red.pinId === black.pinId) || (analysis.netOfPin(red.uid, red.pinId) !== null && analysis.netOfPin(red.uid, red.pinId) === analysis.netOfPin(black.uid, black.pinId));
    if (same) return { value: "0.0", unit: "Ω", detail: `Continuidade: ${pair}`, continuity: true };
    const part = parts.find((p) => p.uid === red.uid);
    const def = part && COMPONENT_BY_ID.get(part.defId);
    if (red.uid === black.uid && def?.ohms !== undefined) {
      const ohms = def.ohms;
      const [value, unit] = ohms >= 1e6 ? [ohms / 1e6, "MΩ"] : ohms >= 1e3 ? [ohms / 1e3, "kΩ"] : [ohms, "Ω"];
      return { value: fmt(value), unit, detail: `Resistência de ${def.name}`, continuity: ohms < 50 };
    }
    return { value: "OL", unit: "Ω", detail: `Circuito aberto: ${pair}`, continuity: false };
  }

  const vr = analysis.pinVolts(red.uid, red.pinId);
  const vb = analysis.pinVolts(black.uid, black.pinId);
  if (vr === null || vb === null) return { value: "0.00", unit: "VDC", detail: `Pino flutuante em ${vr === null ? refLabel(analysis, parts, red) : refLabel(analysis, parts, black)} (sem referência).`, continuity: false };
  return { value: fmt(vr - vb), unit: "VDC", detail: pair, continuity: false };
}

// ── Oscilloscope ───────────────────────────────────────────────────

export interface Trace {
  label: string;
  /** Logic / rail level used to scale the screen. */
  level: number;
  /** Visible window in seconds (10 divisions). */
  window: number;
  /** Repetition period used to animate the sweep. */
  period: number;
  frequency: string;
  sample: (t: number) => number;
}

const bitsMsb = (byte: number, n = 8) => Array.from({ length: n }, (_, i) => (byte >> (n - 1 - i)) & 1);

/** Square-wave framed protocol: returns the bit at time t for a list of bits of fixed width. */
function framed(bits: number[], bitTime: number, idle: number, gap: number) {
  const frame = bits.length * bitTime;
  const total = frame + gap;
  return (t: number) => {
    const local = ((t % total) + total) % total;
    if (local >= frame) return idle;
    return bits[Math.floor(local / bitTime)];
  };
}

export function scopeTrace(analysis: Analysis, parts: PlacedPart[], ref: PinRef | null): Trace | null {
  if (!ref) return null;
  const found = pinDef(parts, ref);
  if (!found) return null;
  const { pin, part } = found;
  const net = analysis.netOfPin(ref.uid, ref.pinId);
  const label = refLabel(analysis, parts, ref);
  const level = analysis.pinVolts(ref.uid, ref.pinId) ?? pin.volts ?? 3.3;
  const netPins = net?.pins ?? [];
  const noise = (t: number, amp: number) => amp * (Math.sin(t * 91_000) * 0.6 + Math.sin(t * 37_300 + 1.3) * 0.4);
  const dc = (v: number, rippleV: number, rippleHz: number, window: number): Trace => ({
    label,
    level: Math.max(v, 1),
    window,
    period: window,
    frequency: rippleV > 0 ? `${(rippleHz / 1000).toFixed(0)} kHz (ripple)` : "DC",
    sample: (t) => v + rippleV * Math.sin(2 * Math.PI * rippleHz * t) + noise(t, v * 0.002),
  });

  if (part.damaged) return { label: `${label} (queimado)`, level: 3.3, window: 1e-3, period: 1e-3, frequency: "—", sample: (t) => noise(t, 0.02) };
  if (pin.kind === "ground" || (net && net.volts === null && netPins.some((p) => p.pin.kind === "ground"))) return dc(0, 0, 0, 1e-3);

  if (pin.kind === "power_out" || pin.kind === "power_in" || (net && net.volts !== null)) {
    const v = net?.volts ?? pin.volts ?? 0;
    const switching = netPins.some((p) => /step|buck|boost|ESC/i.test(COMPONENT_BY_ID.get(parts.find((q) => q.uid === p.uid)?.defId ?? "")?.family ?? ""));
    return dc(v, switching ? Math.max(0.02, v * 0.008) : 0, 150_000, 40e-6);
  }

  const kinds = netPins.map((p) => p.def.code.kind);
  // The bus is defined by the peripheral: an MCU pin's default role (e.g. GPIO18 = SPI SCK) only
  // counts when nothing else on the net says otherwise.
  const probedDef = COMPONENT_BY_ID.get(part.defId);
  const peripherals = netPins.filter((p) => p.def.category !== "mcu");
  const busOf = (probedDef?.category !== "mcu" ? pin.bus : undefined) ?? peripherals.find((p) => p.pin.bus)?.pin.bus ?? (peripherals.length === 0 ? pin.bus : undefined);

  const ultrasonic = netPins.find((p) => p.def.code.kind === "ultrasonic") ?? (probedDef?.code.kind === "ultrasonic" ? { pin } : undefined);
  if (ultrasonic) {
    const echo = (ultrasonic.pin.id === "ECHO" || pin.id === "ECHO") && pin.id !== "TRIG";
    const period = 60e-3;
    if (echo) {
      const width = 20 * 58e-6; // obstacle at 20 cm → 1.16 ms echo
      return { label: `${label} · ECHO (obstáculo a 20 cm)`, level, window: 4e-3, period, frequency: "16,7 Hz", sample: (t) => (((((t % period) + period) % period) > 0.5e-3 && (((t % period) + period) % period) < 0.5e-3 + width) ? level : 0) };
    }
    return { label: `${label} · TRIG (pulso de 10 µs)`, level, window: 60e-6, period: 60e-6, frequency: "16,7 Hz", sample: (t) => ((((t % 60e-6) + 60e-6) % 60e-6) > 10e-6 && (((t % 60e-6) + 60e-6) % 60e-6) < 20e-6 ? level : 0) };
  }

  if (busOf === "i2c_scl" || busOf === "i2c_sda") {
    const device = netPins.find((p) => p.def.code.kind === "i2c" && p.def.code.i2cAddress !== undefined)?.def;
    const addr = device?.code.i2cAddress ?? 0x3c;
    const bitTime = 1 / 400_000;
    // START, 7-bit address, W, ACK, register 0x00, ACK, STOP (idle high).
    const sda = [0, ...bitsMsb(addr, 7), 0, 0, ...bitsMsb(0x00), 0, 0, 1];
    const scl = sda.map((_, i) => (i === 0 || i === sda.length - 1 ? 1 : 0));
    const window = (sda.length + 6) * bitTime;
    const sdaFn = framed(sda, bitTime, 1, 6 * bitTime);
    const sample =
      busOf === "i2c_scl"
        ? (t: number) => {
            const local = ((t % window) + window) % window;
            const i = Math.floor(local / bitTime);
            if (i >= sda.length || scl[i] === 1) return level;
            return (local % bitTime) / bitTime > 0.5 ? level : 0;
          }
        : (t: number) => sdaFn(t) * level;
    return { label: `${label} · I2C 400 kHz → 0x${addr.toString(16)}${device ? ` (${device.name.split(" (")[0]})` : ""}`, level, window, period: window, frequency: "400 kHz", sample };
  }

  if (busOf?.startsWith("spi_")) {
    const bitTime = 1 / 1_000_000;
    const data = busOf === "spi_miso" ? 0x3c : 0xa5;
    const window = 12 * bitTime;
    const bits = bitsMsb(data);
    const sample = (t: number) => {
      const local = ((t % window) + window) % window;
      const i = Math.floor(local / bitTime) - 2;
      const active = i >= 0 && i < 8;
      if (busOf === "spi_cs") return active ? 0 : level;
      if (busOf === "spi_sck") return active && (local % bitTime) / bitTime > 0.5 ? level : 0;
      return active ? bits[i] * level : 0;
    };
    return { label: `${label} · SPI 1 MHz (0x${data.toString(16).toUpperCase()})`, level, window, period: window, frequency: "1 MHz", sample };
  }

  if (busOf === "uart_tx" || busOf === "uart_rx") {
    const baud = kinds.some((k) => k === "uart") && netPins.some((p) => /LiDAR/i.test(p.def.family)) ? 115_200 : 9600;
    const byte = 0x41; // 'A', LSB first
    const bits = [0, ...Array.from({ length: 8 }, (_, i) => (byte >> i) & 1), 1];
    const bitTime = 1 / baud;
    const fn = framed(bits, bitTime, 1, 3 * bitTime);
    const window = 13 * bitTime;
    return { label: `${label} · UART ${baud} 8N1 ('A')`, level, window, period: window, frequency: `${baud} bd`, sample: (t) => fn(t) * level };
  }

  if (busOf === "onewire") {
    const bitTime = 70e-6;
    const bits = [0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1];
    const fn = framed(bits, bitTime, 1, 4 * bitTime);
    const window = 16 * bitTime;
    return { label: `${label} · 1-Wire (resposta do sensor)`, level, window, period: window, frequency: "~14 kbps", sample: (t) => fn(t) * level };
  }

  const servo = netPins.find((p) => p.def.code.kind === "servo");
  if (servo || busOf === "pwm") {
    if (servo) {
      const width = servo.def.family === "ESC" ? 1.2e-3 : 1.5e-3;
      const period = 20e-3;
      return { label: `${label} · PWM 50 Hz, pulso ${(width * 1000).toFixed(1)} ms`, level, window: 25e-3, period, frequency: "50 Hz", sample: (t) => ((((t % period) + period) % period) < width ? level : 0) };
    }
    const period = 1 / 20_000;
    return { label: `${label} · PWM 20 kHz, 50 %`, level, window: 4 * period, period, frequency: "20 kHz", sample: (t) => ((((t % period) + period) % period) < period * 0.5 ? level : 0) };
  }

  if (pin.kind === "motor") {
    const period = 1 / 20_000;
    const v = Math.max(level, 6);
    return { label: `${label} · motor (PWM 20 kHz, 60 %)`, level: v, window: 4 * period, period, frequency: "20 kHz", sample: (t) => ((((t % period) + period) % period) < period * 0.6 ? v : 0.6 * Math.exp(-((t % period) - period * 0.6) / (period * 0.1))) };
  }

  if (pin.kind === "analog" || netPins.some((p) => p.pin.kind === "analog")) {
    const base = level / 2;
    return { label: `${label} · analógico`, level, window: 2, period: 2, frequency: "0,5 Hz", sample: (t) => base + base * 0.35 * Math.sin(2 * Math.PI * 0.5 * t) + noise(t, level * 0.01) };
  }

  if (kinds.includes("digital_out")) {
    return { label: `${label} · saída digital (1 Hz)`, level, window: 2, period: 1, frequency: "1 Hz", sample: (t) => ((((t % 1) + 1) % 1) < 0.5 ? level : 0) };
  }

  return dc(level, 0, 0, 1e-3);
}
