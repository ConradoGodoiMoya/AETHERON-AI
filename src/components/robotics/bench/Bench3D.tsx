"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Environment, Grid, Html, Lightformer, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { benchAudio } from "@/lib/robotics/audio";
import { COMPONENT_BY_ID } from "@/lib/robotics/catalog";
import { autoWireColor, type Analysis } from "@/lib/robotics/electrical";
import { geometryOf, placedPin, WORLD, type PinPoint } from "@/lib/robotics/geometry";
import { snapPlacement } from "@/lib/robotics/placement";
import type { ComponentDef, PinRef, PlacedPart } from "@/lib/robotics/types";
import { useBench } from "@/lib/store/bench";
import { PartModel, S, topHeight } from "./models3d";

const OUT: Record<PinPoint["side"], [number, number]> = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };

/** World position of a pin (top of the part, honouring rotation). */
function pinWorld(part: PlacedPart, def: ComponentDef, pinId: string): { pos: THREE.Vector3; side: PinPoint["side"] } | null {
  const p = placedPin(part, def, pinId);
  return p ? { pos: new THREE.Vector3(p.x * S, topHeight(def), p.y * S), side: p.side } : null;
}

/**
 * Jumper wire under gravity: it leaves each pin upward and outward (stiff connector housing),
 * then sags in the middle proportionally to its length, resting just above the bench at most.
 */
function bezier(a: THREE.Vector3, aSide: PinPoint["side"], b: THREE.Vector3, bSide: PinPoint["side"]): THREE.CubicBezierCurve3 {
  const dist = a.distanceTo(b);
  const reach = Math.min(1.1, 0.18 + dist * 0.22);
  const rise = 0.22;
  const sag = Math.min(1.4, dist * 0.32);
  const floor = 0.03;
  const c1 = a.clone().add(new THREE.Vector3(OUT[aSide][0] * reach, rise - sag, OUT[aSide][1] * reach));
  const c2 = b.clone().add(new THREE.Vector3(OUT[bSide][0] * reach, rise - sag, OUT[bSide][1] * reach));
  c1.y = Math.max(floor, c1.y);
  c2.y = Math.max(floor, c2.y);
  return new THREE.CubicBezierCurve3(a, c1, c2, b);
}

function Tube({ curve, color, radius = 0.018, emissive, onClick }: { curve: THREE.Curve<THREE.Vector3>; color: string; radius?: number; emissive?: string; onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
  const geometry = useMemo(() => new THREE.TubeGeometry(curve, 56, radius, 10, false), [curve, radius]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} castShadow onClick={onClick}>
      <meshStandardMaterial color={color} roughness={0.45} metalness={0.05} emissive={emissive ?? "#000"} emissiveIntensity={emissive ? 0.9 : 0} />
    </mesh>
  );
}

// ── Particles ─────────────────────────────────────────────────────

function spriteTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

class ParticleSystem {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private count = 0;

  constructor(
    private capacity: number,
    size: number,
    blending: THREE.Blending,
    texture: THREE.Texture,
    private colorAt: (t: number) => [number, number, number],
    private gravity: number,
    opacity = 1,
  ) {
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.max = new Float32Array(capacity);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    const material = new THREE.PointsMaterial({ size, map: texture, vertexColors: true, transparent: true, opacity, depthWrite: false, blending, sizeAttenuation: true });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, ttl: number) {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = 0;
    this.max[i] = ttl;
  }

  update(dt: number) {
    for (let i = this.count - 1; i >= 0; i--) {
      this.life[i] += dt;
      if (this.life[i] >= this.max[i]) {
        const last = --this.count;
        this.pos.copyWithin(i * 3, last * 3, last * 3 + 3);
        this.vel.copyWithin(i * 3, last * 3, last * 3 + 3);
        this.life[i] = this.life[last];
        this.max[i] = this.max[last];
        continue;
      }
      this.vel[i * 3 + 1] += this.gravity * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const [r, g, b] = this.colorAt(this.life[i] / this.max[i]);
      this.col.set([r, g, b], i * 3);
    }
    const geometry = this.points.geometry;
    geometry.setDrawRange(0, this.count);
    (geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  get size() {
    return this.count;
  }
}

/** Fire, dense smoke, sparks (countdown) and extinguisher foam over the burning CAD models. */
function Effects({ cursor, spraying }: { cursor: React.MutableRefObject<THREE.Vector3>; spraying: React.MutableRefObject<boolean> }) {
  const systems = useMemo(() => {
    const tex = spriteTexture();
    return {
      flame: new ParticleSystem(3200, 0.75, THREE.AdditiveBlending, tex, (t) => (t < 0.25 ? [1, 0.95, 0.6] : t < 0.55 ? [1, 0.6, 0.12] : t < 0.8 ? [0.9, 0.22, 0.05] : [0.25, 0.08, 0.03]), 1.2),
      smoke: new ParticleSystem(1800, 1.8, THREE.NormalBlending, tex, (t) => [0.13 + t * 0.12, 0.13 + t * 0.12, 0.14 + t * 0.12], 0.25, 0.42),
      spark: new ParticleSystem(1200, 0.07, THREE.AdditiveBlending, tex, (t) => [1, 0.95 - t * 0.5, 0.6 - t * 0.6], -9.8),
      foam: new ParticleSystem(2400, 0.28, THREE.NormalBlending, tex, () => [0.97, 0.98, 1], -6, 0.9),
    };
  }, []);

  useFrame((_, rawDt) => {
    const dt = Math.min(0.05, rawDt);
    const state = useBench.getState();
    const r = (a: number, b: number) => a + Math.random() * (b - a);
    const centerOf = (uid: string) => {
      const part = state.parts.find((p) => p.uid === uid);
      const def = part && COMPONENT_BY_ID.get(part.defId);
      if (!part || !def) return null;
      const g = geometryOf(def);
      return { x: (part.x + g.w / 2) * S, z: (part.y + g.h / 2) * S, w: g.w * S, d: g.h * S, top: topHeight(def) };
    };

    if (state.phase === "countdown" && state.incident) {
      const urgency = 1 + (10 - state.countdown) / 3;
      for (const uid of state.incident.parts) {
        const c = centerOf(uid);
        if (!c) continue;
        if (Math.random() < 0.4 * urgency) for (let i = 0; i < 6; i++) systems.spark.emit(c.x + r(-c.w / 2, c.w / 2), c.top, c.z + r(-c.d / 2, c.d / 2), r(-2, 2), r(1.5, 4), r(-2, 2), r(0.2, 0.5));
        if (state.countdown <= 4 && Math.random() < 0.3) systems.smoke.emit(c.x + r(-0.2, 0.2), c.top, c.z + r(-0.2, 0.2), r(-0.05, 0.05), r(0.3, 0.5), r(-0.05, 0.05), r(2, 3));
      }
    }

    if (state.phase === "fire") {
      for (const f of state.fires) {
        if (f.intensity <= 0) continue;
        const c = centerOf(f.uid);
        if (!c) continue;
        const n = Math.ceil(f.intensity * 14);
        for (let i = 0; i < n; i++) systems.flame.emit(c.x + r(-c.w / 2.4, c.w / 2.4), c.top + r(0, 0.1), c.z + r(-c.d / 2.4, c.d / 2.4), r(-0.15, 0.15), r(0.9, 1.8) * (0.5 + f.intensity), r(-0.15, 0.15), r(0.45, 0.9));
        if (Math.random() < 0.9 * f.intensity) systems.smoke.emit(c.x + r(-0.3, 0.3), c.top + 0.6, c.z + r(-0.3, 0.3), r(-0.12, 0.12), r(0.45, 0.8), r(-0.12, 0.12), r(2.5, 3.8));
        if (Math.random() < 0.2 * f.intensity) systems.spark.emit(c.x, c.top + 0.2, c.z, r(-1.5, 1.5), r(1.5, 3.5), r(-1.5, 1.5), r(0.3, 0.6));
      }
      if (spraying.current) {
        const target = cursor.current;
        const nozzle = new THREE.Vector3(target.x + 0.25, 1.15, target.z + 0.35);
        for (let i = 0; i < 22; i++) {
          const dir = new THREE.Vector3(target.x - nozzle.x + r(-0.35, 0.35), -nozzle.y, target.z - nozzle.z + r(-0.35, 0.35)).normalize().multiplyScalar(r(3.2, 4.6));
          systems.foam.emit(nozzle.x, nozzle.y, nozzle.z, dir.x, dir.y, dir.z, r(0.3, 0.55));
        }
        const remaining = state.spray(target.x / S, target.z / S, dt);
        if (state.fires.length > 0 && remaining <= 0.01) {
          spraying.current = false;
          benchAudio.stopSpray();
          benchAudio.stopAlarm();
          benchAudio.extinguished();
          state.finishFire();
        }
      }
    }

    for (const sys of Object.values(systems)) sys.update(dt);
  });

  return (
    <group>
      {Object.entries(systems).map(([k, sys]) => (
        <primitive key={k} object={sys.points} />
      ))}
    </group>
  );
}

function ExtinguisherModel({ cursor }: { cursor: React.MutableRefObject<THREE.Vector3> }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => ref.current?.position.set(cursor.current.x + 0.45, 0.9, cursor.current.z + 0.55));
  return (
    <group ref={ref} rotation={[0.35, 0, -0.4]}>
      <mesh castShadow>
        <capsuleGeometry args={[0.16, 0.6, 8, 24]} />
        <meshPhysicalMaterial color="#dc2626" roughness={0.25} clearcoat={1} />
      </mesh>
      <mesh position={[0, 0.48, 0]}>
        <cylinderGeometry args={[0.06, 0.08, 0.14, 16]} />
        <meshStandardMaterial color="#1f2937" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[-0.12, 0.42, 0.05]} rotation={[0, 0, 1.1]}>
        <cylinderGeometry args={[0.025, 0.035, 0.35, 12]} />
        <meshStandardMaterial color="#111827" roughness={0.6} />
      </mesh>
    </group>
  );
}

// ── Scene ─────────────────────────────────────────────────────────

/** Event fired by the bench container when a library item is dropped on the 3D canvas. */
export const BENCH_DROP_EVENT = "aetheron:bench-drop";
export type BenchDropDetail = { defId: string; clientX: number; clientY: number };

/** Places library drops exactly under the cursor, on the bench plane. */
function DropTarget() {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const raycaster = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const onDrop = (e: Event) => {
      const { defId, clientX, clientY } = (e as CustomEvent<BenchDropDetail>).detail;
      const def = COMPONENT_BY_ID.get(defId);
      if (!def) return;
      const rect = gl.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
      if (!hit) return;
      const g = geometryOf(def);
      const state = useBench.getState();
      const x = Math.min(WORLD.w - g.w, Math.max(0, Math.round(hit.x / S - g.w / 2)));
      const y = Math.min(WORLD.h - g.h, Math.max(0, Math.round(hit.z / S - g.h / 2)));
      const uid = state.addPart(defId, x, y);
      const part = useBench.getState().parts.find((p) => p.uid === uid);
      if (!part) return;
      const placed = snapPlacement(part, part.x, part.y, useBench.getState().parts);
      useBench.getState().movePart(uid, placed.x, placed.y);
      if (placed.mounted) benchAudio.click();
    };
    window.addEventListener(BENCH_DROP_EVENT, onDrop);
    return () => window.removeEventListener(BENCH_DROP_EVENT, onDrop);
  }, [camera, gl]);
  return null;
}

function Part3D({
  part,
  def,
  powered,
  highlight,
  label,
  onPin,
  onBody,
}: {
  part: PlacedPart;
  def: ComponentDef;
  powered: boolean;
  highlight: "none" | "selected" | "moderate" | "severe";
  label: string;
  onPin: (ref: PinRef) => void;
  onBody: (e: ThreeEvent<PointerEvent>, part: PlacedPart) => void;
}) {
  const g = geometryOf(def);
  const w = g.w * S;
  const d = g.h * S;
  const top = topHeight(def);
  const [hoverPin, setHoverPin] = useState<string | null>(null);
  const mainPins = def.pins.filter((p) => p.kind !== "ground").slice(0, 4).map((p) => p.label);
  const ring = highlight === "severe" ? "#ef4444" : highlight === "moderate" ? "#f59e0b" : highlight === "selected" ? "#a78bfa" : null;

  return (
    <group position={[(part.x + g.w / 2) * S, 0, (part.y + g.h / 2) * S]} rotation-y={(-(part.rot ?? 0) * Math.PI) / 180}>
      <group onPointerDown={(e) => onBody(e, part)}>
        <PartModel def={def} powered={powered} burnt={part.damaged} />
      </group>
      {ring && (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, 0]}>
          <planeGeometry args={[w + 0.16, d + 0.16]} />
          <meshBasicMaterial color={ring} transparent opacity={0.28} />
        </mesh>
      )}
      {g.pins.map((p) => {
        const pin = def.pins.find((q) => q.id === p.id);
        const color = pin?.kind === "ground" ? "#a1a1aa" : pin?.kind === "power_out" || pin?.kind === "power_in" ? "#f87171" : "#facc15";
        return (
          <mesh
            key={p.id}
            position={[(p.x - g.w / 2) * S, top, (p.y - g.h / 2) * S]}
            onClick={(e) => {
              e.stopPropagation();
              onPin({ uid: part.uid, pinId: p.id });
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHoverPin(p.id);
              document.body.style.cursor = "crosshair";
            }}
            onPointerOut={() => {
              setHoverPin(null);
              document.body.style.cursor = "";
            }}
          >
            <sphereGeometry args={[hoverPin === p.id ? 0.05 : 0.032, 14, 14]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={hoverPin === p.id ? 1.4 : 0.35} metalness={0.6} roughness={0.3} />
            {hoverPin === p.id && (
              <Html distanceFactor={9} center position={[0, 0.16, 0]} style={{ pointerEvents: "none" }}>
                <span className="whitespace-nowrap rounded bg-black/85 px-1.5 py-0.5 font-mono text-[10px] text-zinc-100">
                  {pin?.label}
                  {pin?.volts ? ` · ${pin.volts} V` : ""}
                </span>
              </Html>
            )}
          </mesh>
        );
      })}
      {def.category !== "structure" || def.shape === "chassis" ? (
        <Html position={[0, 0.02, d / 2 + 0.22]} center distanceFactor={10} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className={`whitespace-nowrap rounded-md border px-2 py-0.5 text-center shadow-lg backdrop-blur ${part.damaged ? "border-red-500/60 bg-red-950/80" : "border-white/15 bg-black/70"}`}>
            <p className={`text-[11px] font-semibold ${part.damaged ? "text-red-300" : "text-zinc-100"}`}>{part.damaged ? `${label} · QUEIMADO` : label}</p>
            {mainPins.length > 0 && <p className="font-mono text-[9px] text-zinc-400">{mainPins.join(" · ")}{def.pins.length > 4 ? ` +${def.pins.length - 4}` : ""}</p>}
          </div>
        </Html>
      ) : null}
    </group>
  );
}

function Scene({ analysis }: { analysis: Analysis }) {
  const parts = useBench((s) => s.parts);
  const wires = useBench((s) => s.wires);
  const selected = useBench((s) => s.selected);
  const phase = useBench((s) => s.phase);
  const incident = useBench((s) => s.incident);
  const probes = useBench((s) => s.probes);
  const scopeProbe = useBench((s) => s.scopeProbe);

  const controls = useRef<OrbitControlsImpl>(null);
  const cursor = useRef(new THREE.Vector3());
  const spraying = useRef(false);
  const [drag, setDrag] = useState<{ uid: string; ox: number; oz: number } | null>(null);
  const [pending, setPending] = useState<{ from: PinRef; pos: THREE.Vector3; side: PinPoint["side"] } | null>(null);
  const [hover, setHover] = useState(new THREE.Vector3());

  const partById = useMemo(() => new Map(parts.map((p) => [p.uid, p])), [parts]);
  const worldOf = (ref: PinRef) => {
    const part = partById.get(ref.uid);
    const def = part && COMPONENT_BY_ID.get(part.defId);
    return part && def ? pinWorld(part, def, ref.pinId) : null;
  };

  const highlight = useMemo(() => {
    const m = new Map<string, "moderate" | "severe">();
    for (const h of analysis.hazards) for (const uid of h.parts) if (m.get(uid) !== "severe") m.set(uid, h.severity);
    return m;
  }, [analysis.hazards]);
  const faulty = useMemo(() => new Set([...analysis.hazards.filter((h) => h.severity === "severe").flatMap((h) => h.wires), ...(incident?.wires ?? [])]), [analysis.hazards, incident]);

  // Frame the build once when the scene opens (an empty bench frames its default work zone).
  const framed = useRef(false);
  useEffect(() => {
    if (framed.current || !controls.current) return;
    const xs = parts.length ? parts.map((p) => p.x) : [200, 700];
    const ys = parts.length ? parts.map((p) => p.y) : [150, 600];
    const cx = ((Math.min(...xs) + Math.max(...xs)) / 2 + 100) * S;
    const cz = ((Math.min(...ys) + Math.max(...ys)) / 2 + 60) * S;
    controls.current.target.set(cx, 0, cz);
    controls.current.object.position.set(cx + 1.5, 7.5, cz + 7.5);
    controls.current.update();
    framed.current = true;
  }, [parts]);

  useEffect(() => {
    const up = () => {
      if (drag) {
        const state = useBench.getState();
        const part = state.parts.find((p) => p.uid === drag.uid);
        if (part) {
          const placed = snapPlacement(part, part.x, part.y, state.parts);
          state.movePart(part.uid, placed.x, placed.y);
          if (placed.mounted) benchAudio.click();
        }
        setDrag(null);
        if (controls.current) controls.current.enabled = true;
      }
      if (spraying.current) {
        spraying.current = false;
        benchAudio.stopSpray();
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPending(null);
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
    };
  }, [drag]);

  const onPin = (ref: PinRef) => {
    const state = useBench.getState();
    if (state.phase === "fire") return;
    if (state.tool !== "select") {
      state.probePin(ref);
      return;
    }
    const at = worldOf(ref);
    if (!at) return;
    if (!pending) {
      setPending({ from: ref, pos: at.pos, side: at.side });
      return;
    }
    if (pending.from.uid !== ref.uid || pending.from.pinId !== ref.pinId) {
      const pinDef = (r: PinRef) => COMPONENT_BY_ID.get(partById.get(r.uid)?.defId ?? "")?.pins.find((q) => q.id === r.pinId);
      state.addWire(pending.from, ref, state.wireColor === "auto" ? autoWireColor(pinDef(pending.from), pinDef(ref)) : state.wireColor);
      benchAudio.click();
    }
    setPending(null);
  };

  const onBody = (e: ThreeEvent<PointerEvent>, part: PlacedPart) => {
    const state = useBench.getState();
    if (state.phase === "fire" || e.button !== 0) return;
    e.stopPropagation();
    state.select({ type: "part", id: part.uid });
    const def = COMPONENT_BY_ID.get(part.defId);
    if (!def) return;
    const g = geometryOf(def);
    setDrag({ uid: part.uid, ox: e.point.x - (part.x + g.w / 2) * S, oz: e.point.z - (part.y + g.h / 2) * S });
    if (controls.current) controls.current.enabled = false;
  };

  const onPlaneMove = (e: ThreeEvent<PointerEvent>) => {
    cursor.current.copy(e.point);
    if (pending) setHover(e.point.clone());
    if (drag) {
      const part = partById.get(drag.uid);
      const def = part && COMPONENT_BY_ID.get(part.defId);
      if (!part || !def) return;
      const g = geometryOf(def);
      useBench.getState().movePart(part.uid, Math.round((e.point.x - drag.ox) / S - g.w / 2), Math.round((e.point.z - drag.oz) / S - g.h / 2));
    }
  };

  const meterAt = useMemo(() => {
    if (parts.length === 0) return new THREE.Vector3(2, 0, 9);
    const maxY = Math.max(...parts.map((p) => p.y + (geometryOf(COMPONENT_BY_ID.get(p.defId) as ComponentDef)?.h ?? 0)));
    const minX = Math.min(...parts.map((p) => p.x));
    return new THREE.Vector3(minX * S + 0.6, 0, maxY * S + 1.4);
  }, [parts]);

  return (
    <>
      <color attach="background" args={["#06070a"]} />
      <fog attach="fog" args={["#06070a", 18, 42]} />
      <hemisphereLight args={["#dbeafe", "#0b0d12", 0.55]} />
      <directionalLight position={[8, 14, 6]} intensity={2.2} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-16} shadow-camera-right={16} shadow-camera-top={16} shadow-camera-bottom={-16} />
      <Environment resolution={256}>
        <Lightformer intensity={2.5} position={[0, 6, -6]} scale={[14, 4, 1]} />
        <Lightformer intensity={1.2} position={[-8, 4, 2]} rotation-y={Math.PI / 2} scale={[10, 3, 1]} color="#c4b5fd" />
        <Lightformer intensity={1} position={[8, 3, 4]} rotation-y={-Math.PI / 2} scale={[10, 3, 1]} />
      </Environment>

      {/* ESD bench mat + interaction plane */}
      <mesh rotation-x={-Math.PI / 2} position={[12, 0, 8]} receiveShadow onPointerMove={onPlaneMove} onPointerDown={(e) => {
        const state = useBench.getState();
        if (state.phase === "fire" && state.fires.length > 0) {
          cursor.current.copy(e.point);
          spraying.current = true;
          benchAudio.startSpray();
          return;
        }
        if (e.button === 0 && !drag) state.select(null);
      }}>
        <planeGeometry args={[40, 30]} />
        <meshStandardMaterial color="#17232b" roughness={0.92} />
      </mesh>
      <Grid position={[12, 0.002, 8]} args={[40, 30]} cellSize={0.1} cellThickness={0.5} cellColor="#22323d" sectionSize={1} sectionThickness={1} sectionColor="#2e4654" fadeDistance={40} infiniteGrid={false} />

      {parts.map((part) => {
        const def = COMPONENT_BY_ID.get(part.defId);
        if (!def) return null;
        const isSelected = selected?.type === "part" && selected.id === part.uid;
        return <Part3D key={part.uid} part={part} def={def} powered={analysis.powered.has(part.uid)} highlight={highlight.get(part.uid) ?? (isSelected ? "selected" : "none")} label={analysis.labels.get(part.uid) ?? def.name} onPin={onPin} onBody={onBody} />;
      })}

      {wires.map((w) => {
        const a = worldOf(w.from);
        const b = worldOf(w.to);
        if (!a || !b) return null;
        const isSelected = selected?.type === "wire" && selected.id === w.id;
        return (
          <WireMesh
            key={w.id}
            a={a}
            b={b}
            color={isSelected ? "#c4b5fd" : w.color === "#18181b" ? "#27272a" : w.color}
            faulty={faulty.has(w.id)}
            onClick={(e) => {
              e.stopPropagation();
              useBench.getState().select({ type: "wire", id: w.id });
            }}
          />
        );
      })}
      {pending && <Tube curve={bezier(pending.pos, pending.side, hover.lengthSq() ? hover : pending.pos, "top")} color="#a78bfa" radius={0.012} emissive="#7c3aed" />}

      {/* Multimeter on the bench with its two probe leads */}
      {(probes.red || probes.black) && (
        <group>
          <mesh position={[meterAt.x, 0.12, meterAt.z]} castShadow>
            <boxGeometry args={[0.9, 0.24, 1.4]} />
            <meshPhysicalMaterial color="#f59e0b" roughness={0.45} clearcoat={0.4} />
          </mesh>
          <mesh position={[meterAt.x, 0.245, meterAt.z - 0.3]}>
            <boxGeometry args={[0.7, 0.01, 0.4]} />
            <meshStandardMaterial color="#9fb59a" emissive="#9fb59a" emissiveIntensity={0.25} />
          </mesh>
          {(
            [
              [probes.red, "#ef4444", -0.2],
              [probes.black, "#18181b", 0.2],
            ] as const
          ).map(([ref, color, dx]) => {
            const at = ref && worldOf(ref);
            if (!at) return null;
            const tip = at.pos.clone().add(new THREE.Vector3(0, 0.02, 0));
            const jack = new THREE.Vector3(meterAt.x + dx, 0.26, meterAt.z + 0.55);
            const curve = new THREE.CubicBezierCurve3(jack, jack.clone().add(new THREE.Vector3(0, 1.4, 0)), tip.clone().add(new THREE.Vector3(0, 1.6, 0.4)), tip.clone().add(new THREE.Vector3(0, 0.35, 0)));
            return (
              <group key={color}>
                <Tube curve={curve} color={color} radius={0.02} />
                <mesh position={tip.clone().add(new THREE.Vector3(0, 0.2, 0))} rotation-x={Math.PI}>
                  <coneGeometry args={[0.04, 0.32, 16]} />
                  <meshStandardMaterial color={color === "#18181b" ? "#27272a" : color} roughness={0.4} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}
      {scopeProbe && worldOf(scopeProbe) && (
        <mesh position={(worldOf(scopeProbe) as { pos: THREE.Vector3 }).pos.clone().add(new THREE.Vector3(0, 0.22, 0))} rotation-x={Math.PI}>
          <coneGeometry args={[0.045, 0.34, 16]} />
          <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={0.6} />
        </mesh>
      )}

      <DropTarget />
      <Effects cursor={cursor} spraying={spraying} />
      {phase === "fire" && <ExtinguisherModel cursor={cursor} />}

      <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.08} maxPolarAngle={Math.PI / 2.15} minDistance={1.5} maxDistance={30} enableRotate={phase !== "fire"} />
    </>
  );
}

function WireMesh({ a, b, color, faulty, onClick }: { a: { pos: THREE.Vector3; side: PinPoint["side"] }; b: { pos: THREE.Vector3; side: PinPoint["side"] }; color: string; faulty: boolean; onClick: (e: ThreeEvent<MouseEvent>) => void }) {
  const curve = useMemo(() => bezier(a.pos, a.side, b.pos, b.side), [a.pos.x, a.pos.y, a.pos.z, b.pos.x, b.pos.y, b.pos.z, a.side, b.side]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Tube curve={curve} color={faulty ? "#ef4444" : color} emissive={faulty ? "#ef4444" : undefined} onClick={onClick} />;
}

/** 3D bench: real-time PBR scene sharing the same circuit, rules, instruments and incidents as 2D. */
export function Bench3D({ analysis }: { analysis: Analysis }) {
  return (
    <Canvas shadows dpr={[1, 1.75]} camera={{ position: [6, 8, 14], fov: 40, near: 0.05, far: 200 }} gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, outputColorSpace: THREE.SRGBColorSpace }}>
      <Scene analysis={analysis} />
    </Canvas>
  );
}
