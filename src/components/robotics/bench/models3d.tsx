"use client";

import { Suspense, useLayoutEffect, useMemo, useRef } from "react";
import { RoundedBox, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { useCadModelUrl } from "@/lib/robotics/cad-models";
import { geometryOf } from "@/lib/robotics/geometry";
import type { ComponentDef } from "@/lib/robotics/types";

/** World units per bench pixel (the 2D and 3D views share the same layout). */
export const S = 0.01;
export const PCB = 0.05;

/** Height of the top surface where pins sit, per shape. */
export function topHeight(def: ComponentDef): number {
  switch (def.shape) {
    case "board":
    case "module":
      return PCB + 0.11;
    case "chip":
      return 0.14;
    case "battery":
      return 0.32;
    case "motor":
    case "servo":
      return 0.42;
    case "resistor":
    case "capacitor":
    case "led":
      return 0.12;
    case "chassis":
      return 0.06;
    default:
      return 0.12;
  }
}

// ── Materials & textures ──────────────────────────────────────────

const GOLD = new THREE.MeshStandardMaterial({ color: "#d4af37", metalness: 1, roughness: 0.22 });
const TIN = new THREE.MeshStandardMaterial({ color: "#d9dde3", metalness: 1, roughness: 0.28 });
const HEADER = new THREE.MeshStandardMaterial({ color: "#0b0b0d", roughness: 0.6 });
const EPOXY = new THREE.MeshStandardMaterial({ color: "#121214", roughness: 0.45 });
const FR4_EDGE = new THREE.MeshStandardMaterial({ color: "#cbb77a", roughness: 0.7 });
export const CARBON = new THREE.MeshStandardMaterial({ color: "#16110d", roughness: 1, metalness: 0, emissive: new THREE.Color("#3a1204"), emissiveIntensity: 0.35 });

const textureCache = new Map<string, THREE.CanvasTexture>();
const materialCache = new Map<string, THREE.Material | THREE.Material[]>();

/** Cached material (or per-face array) — never recreated on re-render. */
function cachedMaterial<T extends THREE.Material | THREE.Material[]>(key: string, make: () => T): T {
  const hit = materialCache.get(key);
  if (hit) return hit as T;
  const created = make();
  materialCache.set(key, created);
  return created;
}

/** Box faces: +x, −x, +y (top, textured), −y, +z, −z. */
const topFaced = (key: string, tex: THREE.Texture, side: THREE.Material, opts: THREE.MeshStandardMaterialParameters = {}) =>
  cachedMaterial(`faced|${key}`, () => {
    const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, ...opts });
    return [side, side, top, side, side, side];
  });

/** Silkscreen of the board top: solder-mask colour, white legend, part name and pin labels. */
function silkscreen(def: ComponentDef): THREE.CanvasTexture {
  const cached = textureCache.get(def.id);
  if (cached) return cached;
  const g = geometryOf(def);
  const scale = 4;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(64, g.w * scale);
  canvas.height = Math.max(64, g.h * scale);
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.fillStyle = def.color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Subtle copper pour / trace texture under the mask.
  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  ctx.lineWidth = 3;
  for (let i = 0; i < 14; i++) {
    const y = ((i * 37) % canvas.height) + 8;
    ctx.beginPath();
    ctx.moveTo(10, y);
    ctx.lineTo(canvas.width * 0.6, y);
    ctx.lineTo(canvas.width * 0.6 + 20, y + 20);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.textAlign = "center";
  ctx.font = `bold ${Math.max(18, Math.min(34, canvas.width / 14))}px Inter, Arial, sans-serif`;
  ctx.fillText(def.name.replace(/\s*\(.*?\)/g, ""), canvas.width / 2, canvas.height * 0.62, canvas.width - 40);
  ctx.font = `${Math.max(12, Math.min(18, canvas.width / 26))}px "JetBrains Mono", monospace`;
  ctx.fillText(def.manufacturer.toUpperCase(), canvas.width / 2, canvas.height * 0.62 + 26, canvas.width - 40);
  ctx.font = `bold 13px "JetBrains Mono", monospace`;
  for (const p of g.pins) {
    const label = def.pins.find((d) => d.id === p.id)?.label ?? p.id;
    const y = p.side === "bottom" ? p.y * scale - 26 : p.side === "top" ? p.y * scale + 34 : p.y * scale;
    ctx.save();
    ctx.translate(p.x * scale, y);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(label.slice(0, 6), 0, 4);
    ctx.restore();
  }
  // Mounting holes (plated).
  ctx.fillStyle = "#d4af37";
  for (const [x, y] of [[22, 22], [canvas.width - 22, 22], [22, canvas.height - 22], [canvas.width - 22, canvas.height - 22]]) {
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#050505";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d4af37";
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textureCache.set(def.id, tex);
  return tex;
}

/** Laser-etched / printed text on a chip or shield top. */
function marking(key: string, lines: string[], bg: string, fg: string): THREE.CanvasTexture {
  const id = `${key}|${bg}`;
  const cached = textureCache.get(id);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  lines.forEach((l, i) => {
    ctx.font = `${i === 0 ? "bold 26" : "18"}px "JetBrains Mono", monospace`;
    ctx.fillText(l, 128, 62 + i * 30, 236);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(id, tex);
  return tex;
}

/** Deterministic pseudo-random generator so each part type always looks the same. */
function seeded(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

// ── Building blocks ───────────────────────────────────────────────

function Pcb({ def, w, d }: { def: ComponentDef; w: number; d: number }) {
  const materials = cachedMaterial(`pcb|${def.id}`, () => {
    const top = new THREE.MeshPhysicalMaterial({ map: silkscreen(def), roughness: 0.42, clearcoat: 0.8, clearcoatRoughness: 0.25 });
    return [FR4_EDGE, FR4_EDGE, top, FR4_EDGE, FR4_EDGE, FR4_EDGE];
  });
  return (
    <mesh position={[0, PCB / 2, 0]} material={materials} castShadow receiveShadow>
      <boxGeometry args={[w, PCB, d]} />
    </mesh>
  );
}

function Headers({ def }: { def: ComponentDef }) {
  const g = geometryOf(def);
  const rows = new Map<number, number[]>();
  for (const p of g.pins) rows.set(p.y, [...(rows.get(p.y) ?? []), p.x]);
  return (
    <group>
      {[...rows.entries()].map(([py, xs]) => {
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const z = (py - g.h / 2) * S + (py === 0 ? 0.07 : -0.07);
        return (
          <group key={py}>
            <mesh position={[((minX + maxX) / 2 - g.w / 2) * S, PCB + 0.045, z]} material={HEADER} castShadow>
              <boxGeometry args={[(maxX - minX) * S + 0.14, 0.09, 0.1]} />
            </mesh>
            {xs.map((x) => (
              <mesh key={x} position={[(x - g.w / 2) * S, PCB + 0.11, z]} material={GOLD} castShadow>
                <boxGeometry args={[0.026, 0.12, 0.026]} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

function Smd({ def, w, d, count }: { def: ComponentDef; w: number; d: number; count: number }) {
  const parts = useMemo(() => {
    const rnd = seeded(def.id);
    return Array.from({ length: count }, () => {
      const kind = rnd();
      const size: [number, number, number] = kind < 0.25 ? [0.16, 0.035, 0.16] : kind < 0.6 ? [0.06, 0.03, 0.03] : [0.05, 0.035, 0.025];
      const color = kind < 0.25 ? "#111" : kind < 0.6 ? "#7c5a3a" : "#222";
      return { pos: [(rnd() - 0.5) * w * 0.7, PCB + size[1] / 2, (rnd() - 0.5) * d * 0.45] as [number, number, number], size, color };
    });
  }, [def.id, w, d, count]);
  return (
    <group>
      {parts.map((p, i) => (
        <mesh key={i} position={p.pos} castShadow>
          <boxGeometry args={p.size} />
          <meshStandardMaterial color={p.color} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

function Procedural({ def, powered }: { def: ComponentDef; powered: boolean }) {
  const g = geometryOf(def);
  const w = g.w * S;
  const d = g.h * S;
  const name = def.name.replace(/\s*\(.*?\)/g, "");

  switch (def.shape) {
    case "board": {
      const shield = /esp|wroom|wrover|module/i.test(def.name) || def.family.startsWith("ESP");
      const shieldTex = marking(`${def.id}-shield`, [def.manufacturer.toUpperCase(), name.split(" ")[0], "FCC ID 2AC7Z"], "#c9ced6", "#2b2f36");
      return (
        <group>
          <Pcb def={def} w={w} d={d} />
          <Headers def={def} />
          <Smd def={def} w={w} d={d} count={12} />
          {shield ? (
            <group position={[0, PCB, -d * 0.02]}>
              <mesh position={[0, 0.045, 0]} castShadow material={topFaced(`${def.id}-shield`, shieldTex, TIN, { metalness: 0.85, roughness: 0.35 })}>
                <boxGeometry args={[w * 0.32, 0.09, d * 0.42]} />
              </mesh>
              <mesh position={[0, 0.02, -d * 0.27]}>
                <boxGeometry args={[w * 0.3, 0.012, d * 0.12]} />
                <meshStandardMaterial color={def.color} roughness={0.5} />
              </mesh>
            </group>
          ) : (
            <mesh position={[0, PCB + 0.03, 0]} castShadow material={topFaced(`${def.id}-ic`, marking(`${def.id}-ic`, [name.split(" ")[0], def.family], "#121214", "#9ca3af"), EPOXY)}>
              <boxGeometry args={[Math.min(0.5, w * 0.22), 0.06, Math.min(0.5, d * 0.32)]} />
            </mesh>
          )}
          <mesh position={[-w / 2 + 0.06, PCB + 0.07, 0]} material={TIN} castShadow>
            <boxGeometry args={[0.2, 0.14, 0.32]} />
          </mesh>
          <mesh position={[w / 2 - 0.15, PCB + 0.02, d * 0.28]}>
            <boxGeometry args={[0.05, 0.03, 0.03]} />
            <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={powered ? 3 : 0.2} />
          </mesh>
        </group>
      );
    }
    case "module":
      return (
        <group>
          <Pcb def={def} w={w} d={d} />
          <Headers def={def} />
          <Smd def={def} w={w} d={d} count={6} />
          <mesh position={[0, PCB + 0.035, -d * 0.12]} castShadow material={topFaced(`${def.id}-mod`, marking(`${def.id}-mod`, [name.split(" ")[0].slice(0, 10), def.manufacturer.slice(0, 12)], "#121214", "#a1a1aa"), EPOXY)}>
            <boxGeometry args={[Math.min(0.32, w * 0.35), 0.07, Math.min(0.32, d * 0.4)]} />
          </mesh>
          <mesh position={[w / 2 - 0.1, PCB + 0.02, -d / 2 + 0.1]}>
            <boxGeometry args={[0.04, 0.03, 0.03]} />
            <meshStandardMaterial color="#22c55e" emissive="#22c55e" emissiveIntensity={powered ? 3 : 0.15} />
          </mesh>
        </group>
      );
    case "chip":
      return (
        <group>
          <mesh position={[0, 0.07, 0]} castShadow material={topFaced(`${def.id}-chip`, marking(`${def.id}-chip`, [name.slice(0, 14), def.family.slice(0, 16)], def.color, "#d4d4d8"), EPOXY)}>
            <boxGeometry args={[w, 0.12, d * 0.7]} />
          </mesh>
          {g.pins.map((p) => (
            <mesh key={p.id} position={[(p.x - g.w / 2) * S, 0.06, (p.y - g.h / 2) * S * 0.92]} material={TIN}>
              <boxGeometry args={[0.03, 0.12, 0.08]} />
            </mesh>
          ))}
        </group>
      );
    case "battery": {
      const lipo = /lipo/i.test(def.name);
      const wrap = marking(`${def.id}-wrap`, [def.name.replace(/^Bateria |^Célula /, "").slice(0, 18), `${def.pins.find((p) => p.kind === "power_out")?.volts?.toFixed(1)} V`, lipo ? "LiPo · DO NOT SHORT" : "Li-ion"], def.color, "#f8fafc");
      return lipo ? (
        <RoundedBox args={[w * 0.92, 0.28, d * 0.86]} radius={0.04} smoothness={4} position={[0, 0.14, 0]} castShadow>
          <meshPhysicalMaterial map={wrap} roughness={0.35} clearcoat={0.6} />
        </RoundedBox>
      ) : (
        <mesh position={[0, 0.16, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.16, 0.16, w * 0.9, 40]} />
          <meshPhysicalMaterial map={wrap} roughness={0.3} clearcoat={0.8} />
        </mesh>
      );
    }
    case "motor": {
      const tt = /TT/.test(def.name);
      return (
        <group>
          <mesh position={[0, 0.2, -0.05]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.2, 0.2, Math.min(0.7, d * 0.75), 40]} />
            <meshStandardMaterial color={tt ? "#d4d4d8" : def.color} metalness={0.85} roughness={0.32} />
          </mesh>
          {tt && (
            <mesh position={[0, 0.2, d * 0.3]} castShadow>
              <boxGeometry args={[0.42, 0.4, 0.3]} />
              <meshStandardMaterial color="#facc15" roughness={0.55} />
            </mesh>
          )}
          <mesh position={[0, 0.2, -d * 0.45]} rotation={[Math.PI / 2, 0, 0]} material={TIN}>
            <cylinderGeometry args={[0.03, 0.03, 0.2, 16]} />
          </mesh>
        </group>
      );
    }
    case "servo":
      return (
        <group>
          <mesh position={[0, 0.2, 0]} castShadow material={topFaced(`${def.id}-servo`, marking(`${def.id}-servo`, [name.replace("Servo ", "").slice(0, 12), "Servo"], def.color, "#e5e7eb"), cachedMaterial(`plastic|${def.color}`, () => new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.5 })))}>
            <boxGeometry args={[w * 0.7, 0.36, d * 0.55]} />
          </mesh>
          <mesh position={[0, 0.28, 0]} castShadow>
            <boxGeometry args={[w * 0.92, 0.04, d * 0.55]} />
            <meshStandardMaterial color={def.color} roughness={0.5} />
          </mesh>
          <mesh position={[-w * 0.18, 0.42, 0]} castShadow>
            <cylinderGeometry args={[0.07, 0.07, 0.06, 24]} />
            <meshStandardMaterial color="#f1f5f9" roughness={0.6} />
          </mesh>
          <mesh position={[-w * 0.18, 0.46, 0.12]} castShadow>
            <boxGeometry args={[0.06, 0.02, 0.32]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.6} />
          </mesh>
        </group>
      );
    case "resistor": {
      const bands = ["#111", "#7c3f12", "#dc2626", "#d4a017"];
      return (
        <group>
          <mesh position={[0, 0.07, 0]} rotation={[0, 0, Math.PI / 2]} material={TIN}>
            <cylinderGeometry args={[0.008, 0.008, w, 8]} />
          </mesh>
          <mesh position={[0, 0.07, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <capsuleGeometry args={[0.055, w * 0.42, 8, 16]} />
            <meshStandardMaterial color="#e9d8a6" roughness={0.6} />
          </mesh>
          {bands.map((c, i) => (
            <mesh key={i} position={[-w * 0.16 + i * w * 0.1, 0.07, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.058, 0.058, 0.03, 20]} />
              <meshStandardMaterial color={c} roughness={0.5} />
            </mesh>
          ))}
        </group>
      );
    }
    case "capacitor":
      return /eletrol|Super/i.test(def.family + def.name) ? (
        <group>
          <mesh position={[0, 0.18, 0]} castShadow>
            <cylinderGeometry args={[0.13, 0.13, 0.36, 32]} />
            <meshPhysicalMaterial color={def.color} roughness={0.3} clearcoat={0.7} />
          </mesh>
          <mesh position={[0.1, 0.18, 0]}>
            <boxGeometry args={[0.05, 0.36, 0.08]} />
            <meshStandardMaterial color="#e5e7eb" />
          </mesh>
        </group>
      ) : (
        <mesh position={[0, 0.12, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.12, 0.12, 0.05, 24]} />
          <meshStandardMaterial color={def.color} roughness={0.5} />
        </mesh>
      );
    case "led":
      return (
        <group>
          <mesh position={[0, 0.16, 0]} castShadow>
            <capsuleGeometry args={[0.1, 0.16, 8, 24]} />
            <meshPhysicalMaterial color={def.color} transmission={0.6} roughness={0.15} thickness={0.2} emissive={def.color} emissiveIntensity={powered ? 2.5 : 0.05} />
          </mesh>
          <mesh position={[0, 0.03, 0]}>
            <cylinderGeometry args={[0.12, 0.12, 0.03, 24]} />
            <meshStandardMaterial color={def.color} roughness={0.4} />
          </mesh>
        </group>
      );
    case "chassis":
      return (
        <group>
          <RoundedBox args={[w, 0.05, d]} radius={0.05} smoothness={3} position={[0, 0.025, 0]} receiveShadow>
            <meshPhysicalMaterial color={def.color} transmission={0.85} thickness={0.05} roughness={0.08} ior={1.49} />
          </RoundedBox>
          {(def.mounts ?? []).map((m, i) => (
            <mesh key={i} position={[(m.x - g.w / 2) * S, 0.08, (m.y - g.h / 2) * S]} castShadow>
              <cylinderGeometry args={[0.035, 0.035, 0.12, 6]} />
              <meshStandardMaterial color="#c9a227" metalness={1} roughness={0.3} />
            </mesh>
          ))}
        </group>
      );
    case "profile":
      return (
        <group>
          <mesh position={[0, d / 2, 0]} castShadow>
            <boxGeometry args={[w, d, d]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.9} roughness={0.35} />
          </mesh>
          <mesh position={[0, d + 0.001, 0]}>
            <boxGeometry args={[w, 0.002, d * 0.3]} />
            <meshStandardMaterial color="#475569" metalness={0.8} roughness={0.5} />
          </mesh>
        </group>
      );
    case "wheel":
      return (
        <group position={[0, w / 2, 0]} rotation={[0, 0, Math.PI / 2]}>
          <mesh castShadow>
            <torusGeometry args={[w * 0.36, w * 0.13, 16, 48]} />
            <meshStandardMaterial color="#18181b" roughness={0.9} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[w * 0.25, w * 0.25, w * 0.18, 32]} />
            <meshStandardMaterial color="#facc15" roughness={0.5} />
          </mesh>
        </group>
      );
  }
}

/** Real CAD model (.glb) scaled to the part footprint and seated on the bench. */
function GlbModel({ url, def }: { url: string; def: ComponentDef }) {
  const { scene } = useGLTF(url);
  const g = geometryOf(def);
  const object = useMemo(() => {
    const clone = scene.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    const k = Math.min((g.w * S) / Math.max(size.x, 1e-6), (g.h * S) / Math.max(size.z, 1e-6));
    clone.scale.setScalar(k);
    const scaled = new THREE.Box3().setFromObject(clone);
    const center = scaled.getCenter(new THREE.Vector3());
    clone.position.set(-center.x, -scaled.min.y, -center.z);
    clone.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    return clone;
  }, [scene, g.w, g.h]);
  return <primitive object={object} />;
}

/** Procedural PBR model, or the imported CAD model when one exists; carbonised when burnt. */
export function PartModel({ def, powered, burnt }: { def: ComponentDef; powered: boolean; burnt: boolean }) {
  const url = useCadModelUrl(def.id);
  const ref = useRef<THREE.Group>(null);

  useLayoutEffect(() => {
    ref.current?.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (burnt) {
        if (!mesh.userData.original) mesh.userData.original = mesh.material;
        mesh.material = CARBON;
      } else if (mesh.userData.original) {
        mesh.material = mesh.userData.original as THREE.Material | THREE.Material[];
        delete mesh.userData.original;
      }
    });
  });

  return (
    <group ref={ref}>
      {url ? (
        <Suspense fallback={<Procedural def={def} powered={powered} />}>
          <GlbModel url={url} def={def} />
        </Suspense>
      ) : (
        <Procedural def={def} powered={powered} />
      )}
    </group>
  );
}

