import * as THREE from "three";
import { Brush, Evaluator, SUBTRACTION } from "three-bvh-csg";
import { expandSpec, fillFactor, MATERIAL_DENSITY, type BasicPart, type CadSpec, type MassProperties } from "./cad-generator";

/**
 * Three.js side of the CAD generator: turns a CadSpec into solid meshes with real
 * boolean cuts (three-bvh-csg), computes mass properties from those solids and exports
 * binary STL. Z-up, millimetres. Pure JS — runs in the browser and on the server.
 */

export interface CadMeshPart {
  id: string;
  name: string;
  color: string;
  /** Reference component: shown translucent, weighed, excluded from STL and cuts. */
  component: boolean;
  geometry: THREE.BufferGeometry;
}

const DEG = Math.PI / 180;

function primitive(p: BasicPart): THREE.BufferGeometry {
  // Round primitives in Three.js are Y-axis; rotate them so their axis is Z (CAD convention).
  const alongZ = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2);
  switch (p.kind) {
    case "box":
    case "shell":
      return new THREE.BoxGeometry(...p.size); // shells are hollowed in brushFor
    case "cylinder":
    case "tube":
      return alongZ(new THREE.CylinderGeometry(p.radius, p.radius, p.height, p.segments));
    case "cone":
      return alongZ(new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, p.segments));
    case "sphere":
      return new THREE.SphereGeometry(p.radius, 48, 24);
  }
}

function placedBrush(geometry: THREE.BufferGeometry, p: BasicPart): Brush {
  if (p.offset) geometry.translate(...p.offset);
  // Keep only the attributes CSG needs, all non-indexed for consistency.
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute("uv");
  const brush = new Brush(g);
  brush.position.set(p.position[0], p.position[1], p.position[2]);
  // "ZYX" order = X applied first, then Y, then Z — same as OpenSCAD's rotate([x, y, z]).
  brush.rotation.set(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG, "ZYX");
  brush.updateMatrixWorld(true);
  return brush;
}

function brushFor(p: BasicPart, evaluator: Evaluator): Brush {
  const outer = placedBrush(primitive(p), p);
  if (p.kind === "shell") {
    const [x, y, z] = p.size;
    const innerSize: [number, number, number] = p.openTop ? [x - 2 * p.wall, y - 2 * p.wall, z - p.wall + 1] : [x - 2 * p.wall, y - 2 * p.wall, z - 2 * p.wall];
    const inner = new THREE.BoxGeometry(...innerSize);
    // Shift the cavity in the part's local frame before placing it.
    inner.translate(0, 0, p.openTop ? (p.wall + 1) / 2 : 0);
    return evaluator.evaluate(outer, placedBrush(inner, p), SUBTRACTION);
  }
  if (p.kind === "tube") {
    const hole = new THREE.CylinderGeometry(p.innerRadius, p.innerRadius, p.height + 1, p.segments).rotateX(Math.PI / 2);
    return evaluator.evaluate(outer, placedBrush(hole, p), SUBTRACTION);
  }
  return outer;
}

/** Builds one solid per additive part; printed parts get every subtractive cut applied. */
export function buildCadMeshes(spec: CadSpec): CadMeshPart[] {
  const evaluator = new Evaluator();
  evaluator.attributes = ["position", "normal"];
  evaluator.useGroups = false;

  const parts = expandSpec(spec);
  const cutters = parts.filter((p) => p.operation === "subtract").map((p) => brushFor(p, evaluator));
  const cutterBoxes = cutters.map((c) => new THREE.Box3().setFromObject(c));

  return parts
    .filter((p) => p.operation === "add")
    .map((p) => {
      let solid = brushFor(p, evaluator);
      if (!p.component) {
        const box = new THREE.Box3().setFromObject(solid);
        cutters.forEach((cutter, i) => {
          // Skip cutters that cannot touch this part (CSG is the expensive step).
          if (box.intersectsBox(cutterBoxes[i])) solid = evaluator.evaluate(solid, cutter, SUBTRACTION);
        });
      }
      // Bake the transform so every part shares one world-space frame.
      const geometry = solid.geometry.clone().applyMatrix4(solid.matrixWorld);
      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      return { id: p.id, name: p.name, color: p.color, component: p.component, geometry };
    });
}

/** Signed volume (mm³) and centroid of a closed, non-indexed triangle mesh (divergence theorem). */
export function volumeAndCentroid(geometry: THREE.BufferGeometry): { volume: number; centroid: THREE.Vector3 } {
  const pos = geometry.getAttribute("position");
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const centroid = new THREE.Vector3();
  let volume = 0;
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    // Tetrahedron (origin, a, b, c): signed volume = a · (b × c) / 6, centroid = (a + b + c) / 4.
    const v = a.dot(cross.crossVectors(b, c)) / 6;
    volume += v;
    centroid.x += (v * (a.x + b.x + c.x)) / 4;
    centroid.y += (v * (a.y + b.y + c.y)) / 4;
    centroid.z += (v * (a.z + b.z + c.z)) / 4;
  }
  if (Math.abs(volume) > 1e-9) centroid.divideScalar(volume);
  return { volume: Math.abs(volume), centroid };
}

/**
 * Mass and center of mass of the assembly. Printed parts use the CSG solid volume ×
 * material density × fill factor; components use their declared `mass` (or a 1 g/cm³
 * guess when missing) at their geometric centroid.
 */
export function computeMassProperties(spec: CadSpec, meshes: CadMeshPart[] = buildCadMeshes(spec)): MassProperties {
  const density = MATERIAL_DENSITY[spec.material]; // g/cm³
  const fill = fillFactor(spec);
  const declared = new Map(spec.parts.map((p) => [p.id, p.mass]));
  const weighted = new THREE.Vector3();
  let total = 0;
  let printed = 0;
  let components = 0;

  const parts = meshes.map((m) => {
    const { volume, centroid } = volumeAndCentroid(m.geometry);
    const volumeCm3 = volume / 1000;
    const massG = m.component ? (declared.get(m.id) ?? volumeCm3) : (declared.get(m.id) ?? volumeCm3 * density * fill);
    weighted.addScaledVector(centroid, massG);
    total += massG;
    if (m.component) components += massG;
    else printed += massG;
    return { id: m.id, name: m.name, component: m.component, volumeCm3, massG };
  });

  const com = total > 0 ? weighted.divideScalar(total) : weighted;
  return {
    totalMassG: total,
    printedMassG: printed,
    componentMassG: components,
    centerOfMass: [com.x, com.y, com.z],
    parts,
  };
}

export function measure(parts: CadMeshPart[]): { size: THREE.Vector3; center: THREE.Vector3; triangles: number } {
  const box = new THREE.Box3();
  let triangles = 0;
  for (const p of parts) {
    if (p.geometry.boundingBox) box.union(p.geometry.boundingBox);
    triangles += p.geometry.getAttribute("position").count / 3;
  }
  return { size: box.getSize(new THREE.Vector3()), center: box.getCenter(new THREE.Vector3()), triangles };
}

/** Binary STL (80-byte header + 50 bytes per triangle) of the printed parts only. */
export function toBinarySTL(parts: CadMeshPart[], name: string): ArrayBuffer {
  const printable = parts.filter((p) => !p.component);
  const triangles = printable.reduce((n, p) => n + p.geometry.getAttribute("position").count / 3, 0);
  const buffer = new ArrayBuffer(84 + triangles * 50);
  const view = new DataView(buffer);
  const header = `AETHERON OS · ${name}`.slice(0, 79);
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i) & 0x7f);
  view.setUint32(80, triangles, true);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  const ab = new THREE.Vector3();
  let offset = 84;
  for (const part of printable) {
    const pos = part.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      n.subVectors(c, b).cross(ab.subVectors(a, b)).normalize();
      for (const vec of [n, a, b, c]) {
        view.setFloat32(offset, vec.x, true);
        view.setFloat32(offset + 4, vec.y, true);
        view.setFloat32(offset + 8, vec.z, true);
        offset += 12;
      }
      view.setUint16(offset, 0, true);
      offset += 2;
    }
  }
  return buffer;
}
