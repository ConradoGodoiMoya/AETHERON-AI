"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { ContactShadows, Grid, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { Box, Crosshair, Download, Eye, EyeOff, Loader2, RotateCcw, RotateCw } from "lucide-react";
import type { CadSpec } from "@/lib/os/cad-generator";
import { buildCadMeshes, computeMassProperties, measure, toBinarySTL, type CadMeshPart } from "@/lib/os/cad-geometry";
import { cn } from "@/lib/utils";

type MaterialMode = "plastic" | "metal" | "glass" | "xray" | "wire";

const MATERIALS: { id: MaterialMode; label: string }[] = [
  { id: "plastic", label: "Plástico" },
  { id: "metal", label: "Metal" },
  { id: "glass", label: "Vidro" },
  { id: "xray", label: "Raio-X" },
  { id: "wire", label: "Malha" },
];

/** null = each part keeps its own color from the spec. */
const SWATCHES: (string | null)[] = [null, "#8B5CF6", "#E4E4E7", "#3F3F46", "#38BDF8", "#F97316"];

function download(data: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PartMaterial({ mode, color }: { mode: MaterialMode; color: string }) {
  switch (mode) {
    case "metal":
      return <meshStandardMaterial color={color} metalness={0.9} roughness={0.28} />;
    case "glass":
      return <meshPhysicalMaterial color={color} transmission={0.85} thickness={4} roughness={0.08} ior={1.45} transparent opacity={0.9} />;
    case "xray":
      return <meshStandardMaterial color={color} transparent opacity={0.3} depthWrite={false} side={THREE.DoubleSide} emissive={color} emissiveIntensity={0.25} />;
    case "wire":
      return <meshBasicMaterial color={color} wireframe />;
    default:
      return <meshStandardMaterial color={color} metalness={0.05} roughness={0.55} />;
  }
}

function CadScene({
  parts,
  hidden,
  mode,
  color,
  autoRotate,
  controlsRef,
  centerOfMass,
}: {
  centerOfMass: [number, number, number] | null;
  parts: CadMeshPart[];
  hidden: Set<string>;
  mode: MaterialMode;
  color: string | null;
  autoRotate: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl>;
}) {
  const { size, center } = useMemo(() => measure(parts), [parts]);
  const radius = Math.max(size.x, size.y, size.z, 1);
  // Scene is Y-up: the Z-up model is rotated -90° around X and lifted so it rests on the grid.
  const floorY = 0;
  const offset: [number, number, number] = [-center.x, -(center.z - size.z / 2), center.y];

  return (
    <>
      <ambientLight intensity={0.45} />
      <directionalLight position={[radius, radius * 1.6, radius]} intensity={1.6} castShadow />
      <directionalLight position={[-radius, radius * 0.6, -radius]} intensity={0.6} color="#a78bfa" />
      <pointLight position={[0, radius * 0.8, 0]} intensity={radius * 4} distance={radius * 4} color="#8b5cf6" />

      <group position={offset} rotation={[-Math.PI / 2, 0, 0]}>
        {parts.map((p) =>
          hidden.has(p.id) ? null : p.component ? (
            // Reference components (motors, boards, batteries) are not printed: ghosted.
            <mesh key={p.id} geometry={p.geometry}>
              <meshStandardMaterial color={p.color} transparent opacity={0.35} depthWrite={false} />
            </mesh>
          ) : (
            <mesh key={p.id} geometry={p.geometry} castShadow receiveShadow>
              <PartMaterial mode={mode} color={color ?? p.color} />
            </mesh>
          ),
        )}
        {centerOfMass && (
          <group position={centerOfMass}>
            <mesh renderOrder={10}>
              <sphereGeometry args={[radius * 0.018, 24, 16]} />
              <meshBasicMaterial color="#F43F5E" depthTest={false} />
            </mesh>
            {([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map((axis, i) => (
              <mesh key={i} renderOrder={10} rotation={axis[0] ? [0, 0, Math.PI / 2] : axis[2] ? [Math.PI / 2, 0, 0] : [0, 0, 0]}>
                <cylinderGeometry args={[radius * 0.002, radius * 0.002, radius * 0.12, 6]} />
                <meshBasicMaterial color="#F43F5E" depthTest={false} transparent opacity={0.8} />
              </mesh>
            ))}
          </group>
        )}
      </group>

      <Grid
        position={[0, floorY - 0.01, 0]}
        args={[radius * 6, radius * 6]}
        cellSize={10}
        sectionSize={50}
        cellColor="#1E1B4B"
        sectionColor="#4C1D95"
        fadeDistance={radius * 5}
        infiniteGrid
      />
      <ContactShadows position={[0, floorY, 0]} scale={radius * 3} blur={2.4} opacity={0.55} far={radius} />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        autoRotate={autoRotate}
        autoRotateSpeed={0.8}
        enableDamping
        target={[0, size.z / 2, 0]}
        minDistance={radius * 0.3}
        maxDistance={radius * 6}
      />
    </>
  );
}

export function CadViewer({ spec, sourcePath, files }: { spec: CadSpec; sourcePath: string; files: Record<string, { content: string }> }) {
  const [parts, setParts] = useState<CadMeshPart[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<MaterialMode>("plastic");
  const [color, setColor] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const controlsRef = useRef<OrbitControlsImpl>(null);

  // CSG is CPU-heavy: run it after paint so the panel stays responsive.
  useEffect(() => {
    setParts(null);
    setError(null);
    const handle = setTimeout(() => {
      try {
        setParts(buildCadMeshes(spec));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Falha ao gerar a geometria.");
      }
    }, 30);
    return () => clearTimeout(handle);
  }, [spec]);

  useEffect(() => () => parts?.forEach((p) => p.geometry.dispose()), [parts]);

  const stats = useMemo(() => (parts ? measure(parts) : null), [parts]);
  const mass = useMemo(() => (parts ? computeMassProperties(spec, parts) : null), [spec, parts]);
  const [showCom, setShowCom] = useState(true);
  const radius = stats ? Math.max(stats.size.x, stats.size.y, stats.size.z, 1) : 100;
  const base = sourcePath.replace(/\.cad\.json$/, "");
  const scadPath = `${base}.scad`;
  const dxfPath = `${base}-top.dxf`;
  const stem = base.split("/").pop() ?? "carcaca";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-rim/70 px-3 py-2">
        <div className="flex rounded-lg border border-rim bg-void/60 p-0.5" role="radiogroup" aria-label="Material">
          {MATERIALS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => setMode(m.id)}
              className={cn(
                "rounded-md px-2 py-1 text-[11px] transition",
                mode === m.id ? "bg-aether-500/25 text-zinc-100" : "text-zinc-500 hover:text-zinc-200",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Cor">
          {SWATCHES.map((s) => (
            <button
              key={s ?? "parts"}
              type="button"
              role="radio"
              aria-checked={color === s}
              aria-label={s ?? "Cores das peças"}
              title={s ?? "Cores das peças"}
              onClick={() => setColor(s)}
              className={cn("h-5 w-5 rounded-full border transition", color === s ? "border-white ring-2 ring-aether-500/60" : "border-rim")}
              style={{ background: s ?? "conic-gradient(#8B5CF6, #38BDF8, #18181B, #A78BFA, #8B5CF6)" }}
            />
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" className="btn-ghost" onClick={() => setShowCom((s) => !s)} title="Centro de massa" aria-pressed={showCom}>
            <Crosshair className={cn("h-3.5 w-3.5", showCom && "text-rose-300")} />
          </button>
          <button type="button" className="btn-ghost" onClick={() => setAutoRotate((a) => !a)} title="Rotação automática">
            <RotateCw className={cn("h-3.5 w-3.5", autoRotate && "text-aether-300")} />
          </button>
          <button type="button" className="btn-ghost" onClick={() => controlsRef.current?.reset()} title="Restaurar vista">
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="btn-primary h-7 px-2.5 text-xs"
            disabled={!parts}
            onClick={() => parts && download(toBinarySTL(parts, spec.name), `${stem}.stl`, "model/stl")}
          >
            <Download className="h-3.5 w-3.5" /> STL
          </button>
          {files[scadPath] && (
            <button type="button" className="btn-ghost" onClick={() => download(files[scadPath].content, `${stem}.scad`, "text/plain")}>
              SCAD
            </button>
          )}
          {files[dxfPath] && (
            <button type="button" className="btn-ghost" onClick={() => download(files[dxfPath].content, `${stem}-top.dxf`, "application/dxf")}>
              DXF
            </button>
          )}
        </div>
      </div>

      {/* Viewport */}
      <div className="relative min-h-0 flex-1 bg-[radial-gradient(circle_at_50%_45%,rgba(139,92,246,0.12),transparent_70%)]">
        {parts ? (
          <Canvas
            shadows
            dpr={[1, 2]}
            camera={{ position: [radius * 1.3, radius * 0.95, radius * 1.3], fov: 40, near: 0.5, far: radius * 40 }}
            gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
          >
            <CadScene
              parts={parts}
              hidden={hidden}
              mode={mode}
              color={color}
              autoRotate={autoRotate}
              controlsRef={controlsRef}
              centerOfMass={showCom && mass ? mass.centerOfMass : null}
            />
          </Canvas>
        ) : (
          <div className="grid h-full place-items-center gap-2 text-center font-mono text-[11px] text-zinc-500">
            {error ? (
              <span className="text-signal-err">{error}</span>
            ) : (
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-aether-400" /> Calculando geometria sólida (CSG)…
              </span>
            )}
          </div>
        )}

        {/* HUD */}
        <div className="pointer-events-none absolute left-3 top-2 space-y-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
          <p className="flex items-center gap-1.5 text-zinc-300">
            <Box className="h-3 w-3 text-aether-400" /> {spec.name}
          </p>
          {stats && (
            <p>
              {stats.size.x.toFixed(1)} × {stats.size.y.toFixed(1)} × {stats.size.z.toFixed(1)} mm · {spec.material}
            </p>
          )}
          {stats && <p>{parts?.length} sólidos · {Math.round(stats.triangles).toLocaleString("pt-BR")} triângulos</p>}
          {mass && (
            <>
              <p>
                Massa {mass.totalMassG.toFixed(0)} g (impresso {mass.printedMassG.toFixed(0)} g · infill {Math.round(spec.infill * 100)}%) · folga {spec.tolerance} mm
              </p>
              <p className="text-rose-300">
                ● Centro de massa [{mass.centerOfMass.map((c) => c.toFixed(1)).join(", ")}] mm
              </p>
            </>
          )}
        </div>

        {/* Part list */}
        {parts && (
          <ul className="scroll-thin absolute bottom-2 right-2 max-h-[45%] w-48 space-y-0.5 overflow-y-auto rounded-lg border border-rim/70 bg-panel/80 p-1.5 backdrop-blur">
            {parts.map((p) => {
              const off = hidden.has(p.id);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() =>
                      setHidden((h) => {
                        const next = new Set(h);
                        if (off) next.delete(p.id);
                        else next.add(p.id);
                        return next;
                      })
                    }
                    className={cn("flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-[11px]", off ? "text-zinc-600" : "text-zinc-300 hover:bg-aether-500/10")}
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} />
                    <span className="flex-1 truncate">
                      {p.name}
                      {p.component && <span className="ml-1 text-zinc-600">(ref.)</span>}
                    </span>
                    {off ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3 text-zinc-500" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
