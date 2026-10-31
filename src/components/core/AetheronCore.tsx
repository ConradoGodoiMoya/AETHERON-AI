"use client";

import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Float, MeshDistortMaterial, OrbitControls, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import type { CoreStatus } from "@/lib/agent/types";

/** Visual signature of each processing state. */
const STATE_VISUALS: Record<CoreStatus, { color: string; spin: number; distort: number; pulse: number }> = {
  idle: { color: "#8B5CF6", spin: 0.35, distort: 0.22, pulse: 0.6 },
  thinking: { color: "#6366F1", spin: 1.6, distort: 0.55, pulse: 2.4 },
  coding: { color: "#34D399", spin: 1.4, distort: 0.45, pulse: 2.0 },
  tool: { color: "#38BDF8", spin: 1.2, distort: 0.4, pulse: 1.8 },
  responding: { color: "#C084FC", spin: 0.9, distort: 0.32, pulse: 1.2 },
  error: { color: "#F87171", spin: 2.4, distort: 0.7, pulse: 3.2 },
};

type DistortMaterial = React.ElementRef<typeof MeshDistortMaterial>;

function Core({ status }: { status: CoreStatus }) {
  const group = useRef<THREE.Group>(null);
  const crystal = useRef<THREE.Mesh>(null);
  const wire = useRef<THREE.LineSegments>(null);
  const rings = useRef<THREE.Group>(null);
  const plasma = useRef<DistortMaterial>(null);
  const light = useRef<THREE.PointLight>(null);
  const [hovered, setHovered] = useState(false);

  // Mutable animation state, eased toward the target every frame.
  const live = useMemo(
    () => ({ color: new THREE.Color(STATE_VISUALS.idle.color), spin: 0.35, distort: 0.22, pulse: 0.6, scale: 1 }),
    [],
  );
  const wireGeometry = useMemo(() => new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.42, 1)), []);
  const target = useMemo(() => new THREE.Color(), []);

  useFrame((state, delta) => {
    const goal = STATE_VISUALS[status];
    const k = 1 - Math.exp(-delta * 3); // frame-rate independent easing
    target.set(goal.color);
    live.color.lerp(target, k);
    live.spin += (goal.spin - live.spin) * k;
    live.distort += (goal.distort - live.distort) * k;
    live.pulse += (goal.pulse - live.pulse) * k;
    live.scale += ((hovered ? 1.08 : 1) - live.scale) * k;

    const t = state.clock.elapsedTime;
    const breathe = 1 + Math.sin(t * live.pulse) * 0.025;

    if (group.current) group.current.scale.setScalar(live.scale * breathe);
    if (crystal.current) {
      crystal.current.rotation.y += delta * live.spin * 0.4;
      crystal.current.rotation.x += delta * live.spin * 0.15;
    }
    if (wire.current) {
      wire.current.rotation.y -= delta * live.spin * 0.25;
      (wire.current.material as THREE.LineBasicMaterial).color.copy(live.color);
    }
    if (rings.current) {
      rings.current.children.forEach((ring, i) => {
        ring.rotation.z += delta * live.spin * (0.6 + i * 0.35) * (i % 2 ? -1 : 1);
      });
    }
    if (plasma.current) {
      plasma.current.color.copy(live.color);
      plasma.current.emissive.copy(live.color);
      plasma.current.distort = live.distort;
    }
    if (light.current) {
      light.current.color.copy(live.color);
      light.current.intensity = 18 + Math.sin(t * live.pulse * 2) * 6;
    }
  });

  return (
    <Float speed={1.4} rotationIntensity={0.25} floatIntensity={0.6}>
      <group
        ref={group}
        onPointerOver={() => setHovered(true)}
        onPointerOut={() => setHovered(false)}
      >
        <pointLight ref={light} intensity={18} distance={8} decay={2} />

        {/* Plasma heart */}
        <mesh>
          <sphereGeometry args={[0.62, 64, 64]} />
          <MeshDistortMaterial
            ref={plasma}
            color={STATE_VISUALS.idle.color}
            emissive={STATE_VISUALS.idle.color}
            emissiveIntensity={1.6}
            roughness={0.2}
            metalness={0.1}
            distort={0.22}
            speed={1 + STATE_VISUALS[status].spin * 2}
          />
        </mesh>

        {/* Crystalline glass shell */}
        <mesh ref={crystal}>
          <icosahedronGeometry args={[1.18, 0]} />
          <meshPhysicalMaterial
            color="#c4b5fd"
            transmission={0.92}
            thickness={0.6}
            roughness={0.08}
            ior={1.45}
            clearcoat={1}
            clearcoatRoughness={0.05}
            transparent
            opacity={0.55}
            flatShading
          />
        </mesh>

        {/* Lattice */}
        <lineSegments ref={wire} geometry={wireGeometry}>
          <lineBasicMaterial color={STATE_VISUALS.idle.color} transparent opacity={0.45} />
        </lineSegments>

        {/* Orbital rings */}
        <group ref={rings}>
          {[1.85, 2.1, 2.38].map((radius, i) => (
            <mesh key={radius} rotation={[Math.PI / 2 + i * 0.5, i * 0.6, 0]}>
              <torusGeometry args={[radius, 0.006 + i * 0.002, 8, 160]} />
              <meshBasicMaterial color={i === 1 ? "#a78bfa" : "#4c1d95"} transparent opacity={0.7 - i * 0.15} />
            </mesh>
          ))}
        </group>
      </group>
    </Float>
  );
}

export default function AetheronCore({ status }: { status: CoreStatus }) {
  return (
    <Canvas
      camera={{ position: [0, 0, 6], fov: 42 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
    >
      <ambientLight intensity={0.25} />
      <directionalLight position={[4, 5, 3]} intensity={1.2} color="#e9d5ff" />
      <directionalLight position={[-5, -2, -3]} intensity={0.6} color="#4338ca" />
      <Core status={status} />
      <Sparkles
        count={70}
        scale={[6, 4.5, 4]}
        size={1.8}
        speed={status === "idle" ? 0.25 : 0.9}
        color={STATE_VISUALS[status].color}
        opacity={0.7}
      />
      <OrbitControls enablePan={false} enableZoom={false} autoRotate autoRotateSpeed={0.4} rotateSpeed={0.5} />
    </Canvas>
  );
}
