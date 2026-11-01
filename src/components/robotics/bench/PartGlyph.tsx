"use client";

import { memo } from "react";
import { geometryOf } from "@/lib/robotics/geometry";
import type { ComponentDef } from "@/lib/robotics/types";

const BAND = ["#111111", "#7c3f12", "#dc2626", "#f97316", "#facc15", "#16a34a", "#2563eb", "#7c3aed", "#6b7280", "#f8fafc"];
const GOLD = "#d4a017";

/** 4-band colour code: two significant digits, multiplier, tolerance. */
function resistorBands(ohms: number): string[] {
  if (ohms <= 0) return [BAND[0], BAND[0], BAND[0], GOLD];
  let exponent = Math.floor(Math.log10(ohms)) - 1;
  let digits = Math.round(ohms / 10 ** exponent);
  if (digits >= 100) {
    digits = Math.round(digits / 10);
    exponent += 1;
  }
  const multiplier = exponent < 0 ? GOLD : BAND[Math.min(9, exponent)];
  return [BAND[Math.floor(digits / 10)], BAND[digits % 10], multiplier, GOLD];
}

const short = (name: string, max: number) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

interface Props {
  def: ComponentDef;
  damaged: boolean;
  powered: boolean;
  highlight: "none" | "selected" | "moderate" | "severe";
  activePin: string | null;
}

function Body({ def, w, h }: { def: ComponentDef; w: number; h: number }) {
  const label = short(def.name.replace(/\s*\(.*?\)/g, ""), Math.max(8, Math.floor(w / 6.2)));
  switch (def.shape) {
    case "board":
      return (
        <g>
          <rect width={w} height={h} rx={7} fill={def.color} stroke="#000" strokeOpacity={0.5} />
          <rect x={4} y={4} width={w - 8} height={h - 8} rx={5} fill="none" stroke="#ffffff" strokeOpacity={0.12} />
          <rect x={-6} y={h / 2 - 10} width={14} height={20} rx={2} fill="#9ca3af" stroke="#4b5563" />
          <rect x={w / 2 - 26} y={h / 2 - 22} width={52} height={36} rx={3} fill={def.accent ?? "#cbd5e1"} stroke="#64748b" />
          <rect x={w / 2 - 14} y={h / 2 - 12} width={28} height={16} rx={1} fill="#0f172a" opacity={0.85} />
          <rect x={10} y={12} width={w - 20} height={6} rx={1} fill="#0a0a0a" opacity={0.7} />
          <rect x={10} y={h - 18} width={w - 20} height={6} rx={1} fill="#0a0a0a" opacity={0.7} />
          <circle cx={w - 14} cy={h / 2 + 22} r={2.5} fill="#ef4444" />
          <text x={w / 2} y={h / 2 + 30} textAnchor="middle" className="fill-zinc-100" fontSize={9} fontWeight={600}>
            {label}
          </text>
        </g>
      );
    case "battery":
      return (
        <g>
          <defs>
            <linearGradient id={`bat-${def.id}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#ffffff" stopOpacity={0.25} />
              <stop offset="1" stopColor="#000000" stopOpacity={0.25} />
            </linearGradient>
          </defs>
          <rect width={w} height={h} rx={10} fill={def.color} />
          <rect width={w} height={h} rx={10} fill={`url(#bat-${def.id})`} />
          <rect x={w - 6} y={h / 2 - 9} width={8} height={18} rx={2} fill="#9ca3af" />
          <text x={w / 2} y={h / 2 - 2} textAnchor="middle" className="fill-white" fontSize={14} fontWeight={700}>
            {def.pins.find((p) => p.kind === "power_out")?.volts?.toFixed(1)} V
          </text>
          <text x={w / 2} y={h / 2 + 14} textAnchor="middle" className="fill-zinc-200" fontSize={8}>
            {short(def.name.replace("Bateria ", ""), Math.floor(w / 5.5))}
          </text>
          <text x={12} y={18} className="fill-red-300" fontSize={13} fontWeight={700}>
            +
          </text>
          <text x={w - 18} y={18} className="fill-zinc-300" fontSize={13} fontWeight={700}>
            −
          </text>
        </g>
      );
    case "motor":
      return (
        <g>
          <rect x={w / 2 - 34} y={6} width={68} height={h - 18} rx={10} fill={def.color} stroke="#3f3f46" />
          <rect x={w / 2 - 34} y={6} width={18} height={h - 18} rx={6} fill="#000" opacity={0.18} />
          <circle cx={w / 2} cy={h / 2 - 6} r={9} fill="#d4d4d8" stroke="#52525b" />
          <rect x={w / 2 - 2} y={-4} width={4} height={14} fill="#a1a1aa" />
          <text x={w / 2} y={h - 16} textAnchor="middle" className="fill-zinc-900" fontSize={7.5} fontWeight={600}>
            {short(def.name.replace(/^Motor (de passo )?/, ""), 18)}
          </text>
        </g>
      );
    case "servo":
      return (
        <g>
          <rect x={6} y={10} width={w - 12} height={h - 22} rx={4} fill={def.color} stroke="#0f172a" />
          <rect x={0} y={22} width={w} height={8} rx={2} fill={def.color} opacity={0.85} />
          <circle cx={w * 0.32} cy={22} r={9} fill="#e5e7eb" />
          <rect x={w * 0.32 - 3} y={2} width={6} height={22} rx={3} fill="#f8fafc" stroke="#94a3b8" />
          <text x={w / 2 + 10} y={h - 18} textAnchor="middle" className="fill-zinc-100" fontSize={8} fontWeight={600}>
            {short(def.name.replace(/^Servo /, ""), 16)}
          </text>
        </g>
      );
    case "resistor": {
      const bands = resistorBands(def.ohms ?? 0);
      return (
        <g>
          <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke="#d4d4d8" strokeWidth={2} />
          <rect x={22} y={4} width={w - 44} height={h - 8} rx={7} fill="#e9d8a6" stroke="#a16207" strokeOpacity={0.5} />
          {bands.map((c, i) => (
            <rect key={i} x={30 + i * 9 + (i === 3 ? 6 : 0)} y={4} width={5} height={h - 8} fill={c} />
          ))}
        </g>
      );
    }
    case "capacitor": {
      const electrolytic = def.family.includes("eletrol") || def.name.includes("Super");
      return electrolytic ? (
        <g>
          <rect x={w / 2 - 16} y={2} width={32} height={h - 10} rx={6} fill={def.color} stroke="#0f172a" />
          <rect x={w / 2 + 8} y={2} width={6} height={h - 10} fill="#e5e7eb" opacity={0.7} />
          <text x={w / 2 + 11} y={16} textAnchor="middle" fontSize={8} className="fill-zinc-900">
            −
          </text>
        </g>
      ) : (
        <g>
          <ellipse cx={w / 2} cy={h / 2 - 4} rx={18} ry={14} fill={def.color} stroke="#854d0e" />
          <text x={w / 2} y={h / 2 - 1} textAnchor="middle" fontSize={7} className="fill-zinc-900">
            {short(def.name.replace("Capacitor cerâmico ", ""), 9)}
          </text>
        </g>
      );
    }
    case "led":
      return (
        <g>
          <path d={`M ${w / 2 - 12} ${h - 14} L ${w / 2 - 12} ${16} A 12 12 0 0 1 ${w / 2 + 12} ${16} L ${w / 2 + 12} ${h - 14} Z`} fill={def.color} fillOpacity={0.85} stroke="#ffffff" strokeOpacity={0.4} />
          <rect x={w / 2 - 15} y={h - 16} width={30} height={4} rx={1} fill={def.color} />
          <ellipse cx={w / 2 - 4} cy={14} rx={3} ry={6} fill="#ffffff" opacity={0.45} />
        </g>
      );
    case "chassis":
      return (
        <g>
          <rect width={w} height={h} rx={18} fill={def.color} fillOpacity={0.16} stroke={def.color} strokeOpacity={0.7} strokeWidth={2} strokeDasharray="1 0" />
          <rect x={10} y={10} width={w - 20} height={h - 20} rx={12} fill="none" stroke={def.color} strokeOpacity={0.25} />
          {(def.mounts ?? []).map((m, i) => (
            <g key={i}>
              <circle cx={m.x} cy={m.y} r={7} fill="#0b0d12" stroke={def.color} strokeOpacity={0.8} />
              <circle cx={m.x} cy={m.y} r={2.5} fill={def.color} opacity={0.8} />
            </g>
          ))}
          <text x={14} y={24} className="fill-zinc-300" fontSize={10} fontWeight={600}>
            {short(def.name, 40)}
          </text>
        </g>
      );
    case "profile":
      return (
        <g>
          <rect width={w} height={h} rx={2} fill="#cbd5e1" stroke="#64748b" />
          <rect y={h / 2 - 1.5} width={w} height={3} fill="#64748b" opacity={0.6} />
          {(def.mounts ?? []).map((m, i) => (
            <circle key={i} cx={m.x} cy={m.y} r={3} fill="#334155" />
          ))}
        </g>
      );
    case "wheel":
      return (
        <g>
          <circle cx={w / 2} cy={h / 2} r={w / 2 - 2} fill="#18181b" stroke="#3f3f46" strokeWidth={4} />
          <circle cx={w / 2} cy={h / 2} r={w / 4} fill="#facc15" opacity={0.85} />
          <circle cx={w / 2} cy={h / 2} r={4} fill="#111827" />
        </g>
      );
    case "chip":
      return (
        <g>
          <rect width={w} height={h} rx={4} fill={def.color} stroke="#000" strokeOpacity={0.5} />
          <circle cx={9} cy={9} r={2.5} fill="#ffffff" opacity={0.25} />
          <text x={w / 2} y={h / 2 + 3} textAnchor="middle" className="fill-zinc-200" fontSize={8} fontWeight={600}>
            {label}
          </text>
        </g>
      );
    case "module":
    default:
      return (
        <g>
          <rect width={w} height={h} rx={5} fill={def.color} stroke="#000" strokeOpacity={0.45} />
          <rect x={3} y={3} width={w - 6} height={h - 6} rx={4} fill="none" stroke="#ffffff" strokeOpacity={0.1} />
          <rect x={w / 2 - 12} y={10} width={24} height={20} rx={2} fill="#0a0a0a" />
          <circle cx={8} cy={8} r={2.5} fill="#0b0d12" stroke="#d4a017" strokeOpacity={0.6} />
          <circle cx={w - 8} cy={8} r={2.5} fill="#0b0d12" stroke="#d4a017" strokeOpacity={0.6} />
          <text x={w / 2} y={h - 14} textAnchor="middle" className="fill-zinc-100" fontSize={8} fontWeight={600}>
            {label}
          </text>
        </g>
      );
  }
}

/** One component on the bench: realistic body, header pins with labels, status overlays. */
export const PartGlyph = memo(function PartGlyph({ def, damaged, powered, highlight, activePin }: Props) {
  const g = geometryOf(def);
  const outline = highlight === "severe" ? "#ef4444" : highlight === "moderate" ? "#f59e0b" : highlight === "selected" ? "#a78bfa" : null;
  return (
    <g>
      <g style={damaged ? { filter: "grayscale(1) brightness(0.35) sepia(0.4)" } : undefined}>
        <Body def={def} w={g.w} h={g.h} />
      </g>
      {damaged && (
        <g>
          <rect width={g.w} height={g.h} rx={6} fill="url(#char)" opacity={0.75} />
          <text x={g.w / 2} y={g.h / 2 + 4} textAnchor="middle" fontSize={10} fontWeight={800} className="fill-red-400" letterSpacing={1}>
            QUEIMADO
          </text>
        </g>
      )}
      {powered && !damaged && def.category !== "structure" && <circle cx={g.w - 6} cy={6} r={3} fill="#34d399" className="drop-shadow-[0_0_4px_#34d399]" />}
      {outline && <rect x={-4} y={-4} width={g.w + 8} height={g.h + 8} rx={9} fill="none" stroke={outline} strokeWidth={2} className={highlight === "severe" || highlight === "moderate" ? "animate-pulse" : undefined} />}
      {g.pins.map((p) => {
        const pin = def.pins.find((d) => d.id === p.id);
        const color = pin?.kind === "ground" ? "#a1a1aa" : pin?.kind === "power_out" || pin?.kind === "power_in" ? "#f87171" : "#d4a017";
        const labelY = p.side === "bottom" ? p.y - 7 : p.side === "top" ? p.y + 12 : p.y - 8;
        return (
          <g key={p.id} data-pin={p.id} className="cursor-crosshair">
            <circle cx={p.x} cy={p.y} r={activePin === p.id ? 6 : 4.2} fill={color} stroke="#0b0d12" strokeWidth={1.2} data-pin={p.id} />
            {def.shape !== "resistor" && (
              <text x={p.x} y={labelY} textAnchor="middle" fontSize={6.5} className="pointer-events-none fill-zinc-300" style={{ fontFamily: "var(--font-jetbrains)" }}>
                {short(pin?.label ?? p.id, 6)}
              </text>
            )}
            <title>{`${pin?.label ?? p.id} · ${pin?.kind ?? ""}${pin?.volts ? ` · ${pin.volts} V` : ""}${pin?.maxVolts ? ` (máx. ${pin.maxVolts} V)` : ""}`}</title>
          </g>
        );
      })}
    </g>
  );
});
