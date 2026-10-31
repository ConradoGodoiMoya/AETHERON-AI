import { z } from "zod";

/**
 * AETHERON OS · Gerador CAD (Divisão 3 — Robotics & Hardware)
 *
 * Converte uma especificação física (peças primitivas + operações booleanas) em
 * artefatos de fabricação. A especificação é a fonte de verdade:
 *   - <slug>.cad.json  → lida pelo visualizador 3D (Three.js + CSG, ver cad-geometry.ts)
 *   - <slug>.scad      → modelo paramétrico OpenSCAD (render/exportação STL e CSG nativas)
 *   - <slug>-top.dxf   → vista superior 2D (contornos e furos) para corte a laser/CNC
 *   - .stl             → gerado no navegador a partir da mesma geometria (botão de download)
 *
 * Convenções: milímetros, eixo Z para cima, origem no centro da base do conjunto.
 * Rotações em graus, aplicadas em X, depois Y, depois Z (mesma semântica do OpenSCAD).
 * Peças "subtract" são removidas de todas as peças impressas (furos, rasgos, encaixes).
 *
 * Fabricação:
 *   - tolerance (0.2–0.4 mm) é a folga por lado aplicada a recortes com fit "clearance";
 *     fit "press" usa uma folga mínima de interferência (0.05 mm).
 *   - screwHole / boss geram furos e torres M3/M4 com diâmetros padronizados.
 *   - component: true marca peças de referência (motores, placas, baterias): entram no
 *     modelo e no centro de massa (com `mass` em gramas), mas não são impressas nem cortadas.
 */

const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const dim = z.number().min(0.1).max(2000);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

// ── Fixadores padronizados ─────────────────────────────────────────

export type ScrewSize = "M3" | "M4";
export type ScrewStyle = "clearance" | "tap" | "insert" | "nut";

/**
 * Diâmetros em mm para FDM: passagem ISO 273 (média), furo para autoatarraxante em
 * plástico, inserto térmico (latão) e porca sextavada (entre faces) para alojamento.
 */
export const SCREW_TABLE: Record<
  ScrewSize,
  { clearance: number; tap: number; insert: number; insertDepth: number; nutFlats: number; nutThickness: number; headDiameter: number; headDepth: number; bossDiameter: number }
> = {
  M3: { clearance: 3.4, tap: 2.5, insert: 4.0, insertDepth: 5.7, nutFlats: 5.5, nutThickness: 2.4, headDiameter: 6.5, headDepth: 3.2, bossDiameter: 7.5 },
  M4: { clearance: 4.5, tap: 3.3, insert: 5.6, insertDepth: 8.1, nutFlats: 7.0, nutThickness: 3.2, headDiameter: 8.5, headDepth: 4.2, bossDiameter: 9.5 },
};

const partBase = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/i),
  name: z.string().min(1).max(80),
  operation: z.enum(["add", "subtract"]).default("add"),
  position: vec3.default([0, 0, 0]),
  rotation: vec3.default([0, 0, 0]),
  color: hexColor.default("#8B5CF6"),
  /** Subtract parts: "clearance" grows the cut by the spec tolerance per side. */
  fit: z.enum(["none", "clearance", "press"]).default("none"),
  /** Reference component (motor, board, battery): modelled and weighed, never printed. */
  component: z.boolean().default(false),
  /** Mass in grams (required for meaningful component weight; printed parts are computed). */
  mass: z.number().min(0).max(100_000).optional(),
});

const screw = z.enum(["M3", "M4"]);

export const cadPartSchema = z.discriminatedUnion("kind", [
  partBase.extend({ kind: z.literal("box"), size: z.tuple([dim, dim, dim]) }),
  partBase.extend({
    kind: z.literal("shell"),
    size: z.tuple([dim, dim, dim]),
    wall: z.number().min(0.4).max(50),
    openTop: z.boolean().default(true),
  }),
  partBase.extend({ kind: z.literal("cylinder"), radius: dim, height: dim, segments: z.number().int().min(6).max(128).default(48) }),
  partBase.extend({
    kind: z.literal("tube"),
    radius: dim,
    innerRadius: dim,
    height: dim,
    segments: z.number().int().min(6).max(128).default(48),
  }),
  partBase.extend({
    kind: z.literal("cone"),
    radiusBottom: z.number().min(0).max(2000),
    radiusTop: z.number().min(0).max(2000),
    height: dim,
    segments: z.number().int().min(6).max(128).default(48),
  }),
  partBase.extend({ kind: z.literal("sphere"), radius: dim }),
  // Standardised fastener hole along the part's local Z (always a cut).
  partBase.extend({
    kind: z.literal("screwHole"),
    screw,
    style: z.enum(["clearance", "tap", "insert", "nut"]).default("clearance"),
    depth: dim,
    head: z.enum(["none", "counterbore"]).default("none"),
  }),
  // Screw boss (standoff) with its matching pilot/insert hole.
  partBase.extend({
    kind: z.literal("boss"),
    screw,
    style: z.enum(["tap", "insert"]).default("insert"),
    height: dim,
  }),
]);

export const cadSpecSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(1000).default(""),
  units: z.literal("mm").default("mm"),
  material: z.enum(["PLA", "PETG", "ABS", "Nylon", "Alumínio", "Aço", "Acrílico"]).default("PETG"),
  /** Clearance per side for fit:"clearance" cuts (FDM: 0.2–0.4 mm). */
  tolerance: z.number().min(0.2).max(0.4).default(0.3),
  /** Infill fraction for printed parts (mass estimate). */
  infill: z.number().min(0.05).max(1).default(0.4),
  parts: z.array(cadPartSchema).min(1).max(80),
});

export type CadSpec = z.infer<typeof cadSpecSchema>;
export type CadPart = z.infer<typeof cadPartSchema>;

/** Primitive kinds the geometry and OpenSCAD backends understand directly. */
type BasicKind = "box" | "shell" | "cylinder" | "tube" | "cone" | "sphere";
export type BasicPart = Extract<CadPart, { kind: BasicKind }> & {
  /** Local-frame offset applied before the part's rotation/position (multi-primitive features). */
  offset?: [number, number, number];
};

/** Material density in g/cm³. */
export const MATERIAL_DENSITY: Record<CadSpec["material"], number> = {
  PLA: 1.24,
  PETG: 1.27,
  ABS: 1.04,
  Nylon: 1.14,
  Alumínio: 2.7,
  Aço: 7.85,
  Acrílico: 1.18,
};

/**
 * Effective solid fraction of a printed part. FDM parts are walls/skins + infill, so
 * mass ≈ volume × density × (infill + (1 − infill) × 0.3); machined metals are solid.
 */
export function fillFactor(spec: Pick<CadSpec, "material" | "infill">): number {
  if (spec.material === "Alumínio" || spec.material === "Aço") return 1;
  return Math.min(1, spec.infill + (1 - spec.infill) * 0.3);
}

const FIT_PRESS = 0.05;

/** Grows a cut primitive by `g` per side (box: each axis ±g, round parts: radius +g). */
function grow(p: BasicPart, g: number): BasicPart {
  if (g <= 0) return p;
  switch (p.kind) {
    case "box":
    case "shell":
      return { ...p, size: [p.size[0] + 2 * g, p.size[1] + 2 * g, p.size[2] + 2 * g] };
    case "cylinder":
      return { ...p, radius: p.radius + g };
    case "tube":
      return { ...p, radius: p.radius + g, innerRadius: Math.max(0.1, p.innerRadius - g) };
    case "cone":
      return { ...p, radiusBottom: p.radiusBottom + g, radiusTop: p.radiusTop + g };
    case "sphere":
      return { ...p, radius: p.radius + g };
  }
}

/**
 * Expands fasteners into primitives and applies fits. Every backend (Three.js CSG,
 * OpenSCAD, DXF, bounds) works on this normalised list, so they always agree.
 */
export function expandSpec(spec: CadSpec): BasicPart[] {
  const out: BasicPart[] = [];
  for (const p of spec.parts) {
    if (p.kind === "screwHole") {
      const s = SCREW_TABLE[p.screw];
      const base = { ...p, operation: "subtract" as const, fit: "none" as const, segments: 32 };
      const diameter = p.style === "tap" ? s.tap : p.style === "insert" ? s.insert : s.clearance;
      const depth = p.style === "insert" ? Math.max(p.depth, s.insertDepth) : p.depth;
      out.push({ ...base, kind: "cylinder", id: `${p.id}`, radius: diameter / 2, height: depth });
      if (p.style === "nut") {
        // Hex nut trap at the bottom end: a 6-sided cylinder sized across corners + tolerance.
        const acrossCorners = s.nutFlats / Math.cos(Math.PI / 6);
        out.push({
          ...base,
          kind: "cylinder",
          id: `${p.id}-porca`,
          name: `${p.name} (porca)`,
          radius: acrossCorners / 2 + spec.tolerance,
          height: s.nutThickness + spec.tolerance,
          segments: 6,
          offset: [0, 0, -depth / 2 + (s.nutThickness + spec.tolerance) / 2],
        });
      }
      if (p.head === "counterbore") {
        out.push({
          ...base,
          kind: "cylinder",
          id: `${p.id}-cabeca`,
          name: `${p.name} (cabeça)`,
          radius: s.headDiameter / 2,
          height: s.headDepth,
          offset: [0, 0, depth / 2 - s.headDepth / 2],
        });
      }
      continue;
    }
    if (p.kind === "boss") {
      const s = SCREW_TABLE[p.screw];
      const hole = p.style === "tap" ? s.tap : s.insert;
      out.push({
        ...p,
        kind: "tube",
        operation: "add",
        radius: s.bossDiameter / 2 + (p.style === "insert" ? 0.5 : 0),
        innerRadius: hole / 2,
        height: p.height,
        segments: 32,
      });
      continue;
    }
    const growth = p.operation === "subtract" ? (p.fit === "clearance" ? spec.tolerance : p.fit === "press" ? FIT_PRESS : 0) : 0;
    out.push(grow(p, growth));
  }
  return out;
}

/** JSON Schema of the spec, exposed to the model as the `set_cad_spec` tool input. */
export const CAD_SPEC_JSON_SCHEMA = {
  type: "object" as const,
  properties: {
    name: { type: "string", description: "Nome do conjunto, ex.: Chassi do Rover R1" },
    description: { type: "string" },
    material: { type: "string", enum: ["PLA", "PETG", "ABS", "Nylon", "Alumínio", "Aço", "Acrílico"] },
    tolerance: { type: "number", description: "Folga por lado para encaixes (0.2–0.4 mm)" },
    infill: { type: "number", description: "Preenchimento das peças impressas (0.05–1)" },
    parts: {
      type: "array",
      description: "Peças em mm, Z para cima, origem no centro da base. 'subtract' corta todas as peças impressas.",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          kind: { type: "string", enum: ["box", "shell", "cylinder", "tube", "cone", "sphere", "screwHole", "boss"] },
          operation: { type: "string", enum: ["add", "subtract"] },
          position: { type: "array", items: { type: "number" }, description: "Centro da peça [x, y, z]" },
          rotation: { type: "array", items: { type: "number" }, description: "Graus [rx, ry, rz]; cilindros/furos apontam em Z" },
          color: { type: "string", description: "#RRGGBB" },
          fit: { type: "string", enum: ["none", "clearance", "press"], description: "Recortes de encaixe" },
          component: { type: "boolean", description: "Componente de referência (não impresso)" },
          mass: { type: "number", description: "Massa em gramas (componentes)" },
          size: { type: "array", items: { type: "number" }, description: "box/shell: [x, y, z]" },
          wall: { type: "number", description: "shell: espessura da parede" },
          openTop: { type: "boolean", description: "shell: sem tampa" },
          radius: { type: "number" },
          innerRadius: { type: "number", description: "tube" },
          radiusBottom: { type: "number" },
          radiusTop: { type: "number" },
          height: { type: "number" },
          segments: { type: "number" },
          screw: { type: "string", enum: ["M3", "M4"], description: "screwHole/boss" },
          style: { type: "string", enum: ["clearance", "tap", "insert", "nut"], description: "screwHole: tipo de furo; boss: tap/insert" },
          depth: { type: "number", description: "screwHole: profundidade" },
          head: { type: "string", enum: ["none", "counterbore"], description: "screwHole: rebaixo da cabeça" },
        },
        required: ["id", "name", "kind"],
      },
    },
  },
  required: ["name", "parts"],
};

/** Detects requests that involve a physical product, so the pipeline asks for a CAD spec. */
export function wantsHardware(prompt: string): boolean {
  return /\b(rob[ôo]s?|robot|hardware|carca[çc]a|chassi|chassis|gabinete|case|inv[óo]lucro|drone|bra[çc]o rob[óo]tico|garra|sensor(es)?|arduino|raspberry|esp32|impress[ãa]o 3d|3d print|dispositivo|iot|enclosure|housing|firmware)\b/i.test(
    prompt,
  );
}

export function cadSlug(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "carcaca"
  );
}

// ── OpenSCAD ────────────────────────────────────────────────────────

const f = (n: number) => Number(n.toFixed(3)).toString();
const v = (a: readonly number[]) => `[${a.map(f).join(", ")}]`;

function scadPrimitive(p: BasicPart): string {
  switch (p.kind) {
    case "box":
      return `cube(${v(p.size)}, center = true);`;
    case "shell": {
      const [x, y, zz] = p.size;
      const inner = p.openTop ? [x - 2 * p.wall, y - 2 * p.wall, zz - p.wall + 1] : [x - 2 * p.wall, y - 2 * p.wall, zz - 2 * p.wall];
      const shift = p.openTop ? (p.wall + 1) / 2 : 0;
      return `difference() {\n      cube(${v(p.size)}, center = true);\n      translate([0, 0, ${f(shift)}]) cube(${v(inner)}, center = true);\n    }`;
    }
    case "cylinder":
      return `cylinder(h = ${f(p.height)}, r = ${f(p.radius)}, center = true, $fn = ${p.segments});`;
    case "tube":
      return `difference() {\n      cylinder(h = ${f(p.height)}, r = ${f(p.radius)}, center = true, $fn = ${p.segments});\n      cylinder(h = ${f(p.height + 1)}, r = ${f(p.innerRadius)}, center = true, $fn = ${p.segments});\n    }`;
    case "cone":
      return `cylinder(h = ${f(p.height)}, r1 = ${f(p.radiusBottom)}, r2 = ${f(p.radiusTop)}, center = true, $fn = ${p.segments});`;
    case "sphere":
      return `sphere(r = ${f(p.radius)}, $fn = 48);`;
  }
}

/** `modifier` "%" renders the part as a transparent reference that is excluded from the export. */
function scadPart(p: BasicPart, modifier = ""): string {
  const hex = p.color.slice(1);
  const rgb = [0, 2, 4].map((i) => f(parseInt(hex.slice(i, i + 2), 16) / 255));
  const local = p.offset ? `translate(${v(p.offset)}) ` : "";
  return `  // ${p.name}\n  ${modifier}color([${rgb.join(", ")}]) translate(${v(p.position)}) rotate(${v(p.rotation)}) ${local}\n    ${scadPrimitive(p)}`;
}

export function toOpenSCAD(spec: CadSpec): string {
  const parts = expandSpec(spec);
  const printed = parts.filter((p) => p.operation === "add" && !p.component);
  const components = parts.filter((p) => p.operation === "add" && p.component);
  const cuts = parts.filter((p) => p.operation === "subtract");
  return [
    `// ${spec.name} — gerado pelo AETHERON OS`,
    `// ${spec.description}`.trimEnd(),
    `// Unidades: mm · Material: ${spec.material} · Folga de encaixe: ${spec.tolerance} mm/lado · Infill: ${Math.round(spec.infill * 100)}%`,
    `// Exportar: F6 (render) → File › Export › STL. Componentes (%) aparecem só na pré-visualização.`,
    "",
    "difference() {",
    "  union() {",
    printed.map((p) => scadPart(p).replace(/^/gm, "  ")).join("\n"),
    "  }",
    cuts.length > 0 ? cuts.map((p) => scadPart(p)).join("\n") : "  // sem recortes",
    "}",
    "",
    components.length > 0 ? "// Componentes de referência (não impressos)" : "",
    ...components.map((p) => scadPart(p, "%")),
    "",
  ].join("\n");
}

// ── DXF (vista superior, R12 ASCII) ────────────────────────────────

function rotateXY([x, y]: [number, number], deg: number): [number, number] {
  const r = (deg * Math.PI) / 180;
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
}

/** Top-view projection of printed parts and cuts. Tilted parts and components are skipped. */
export function toDXF(spec: CadSpec): string {
  const out: string[] = ["0", "SECTION", "2", "ENTITIES"];
  const line = (layer: string, a: [number, number], b: [number, number]) =>
    out.push("0", "LINE", "8", layer, "10", f(a[0]), "20", f(a[1]), "30", "0", "11", f(b[0]), "21", f(b[1]), "31", "0");
  const circle = (layer: string, c: [number, number], r: number) =>
    out.push("0", "CIRCLE", "8", layer, "10", f(c[0]), "20", f(c[1]), "30", "0", "40", f(r));

  for (const p of expandSpec(spec)) {
    if (p.component) continue;
    const [rx, ry, rz] = p.rotation;
    if (Math.abs(rx) % 180 > 0.01 || Math.abs(ry) % 180 > 0.01) continue; // not Z-aligned: no clean top outline
    const layer = p.operation === "add" ? "CONTORNO" : "FUROS";
    const [ox, oy] = rotateXY([p.offset?.[0] ?? 0, p.offset?.[1] ?? 0], rz);
    const center: [number, number] = [p.position[0] + ox, p.position[1] + oy];
    const rect = (w: number, d: number, inset = 0) =>
      ([[-w / 2 + inset, -d / 2 + inset], [w / 2 - inset, -d / 2 + inset], [w / 2 - inset, d / 2 - inset], [-w / 2 + inset, d / 2 - inset]] as [number, number][]).map((c) => {
        const [x, y] = rotateXY(c, rz);
        return [x + center[0], y + center[1]] as [number, number];
      });

    if (p.kind === "box" || p.kind === "shell") {
      const outer = rect(p.size[0], p.size[1]);
      outer.forEach((c, i) => line(layer, c, outer[(i + 1) % 4]));
      if (p.kind === "shell") {
        const inner = rect(p.size[0], p.size[1], p.wall);
        inner.forEach((c, i) => line("PAREDE_INTERNA", c, inner[(i + 1) % 4]));
      }
    } else if (p.kind === "cylinder" || p.kind === "tube" || p.kind === "sphere") {
      circle(layer, center, p.radius);
      if (p.kind === "tube") circle("FUROS", center, p.innerRadius);
    } else if (p.kind === "cone") {
      circle(layer, center, Math.max(p.radiusBottom, p.radiusTop));
    }
  }
  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\n");
}

// ── Bounding box ───────────────────────────────────────────────────

export function approximateBounds(spec: CadSpec): { min: number[]; max: number[]; size: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of expandSpec(spec)) {
    if (p.operation !== "add") continue;
    const half =
      p.kind === "box" || p.kind === "shell"
        ? p.size.map((s) => s / 2)
        : p.kind === "sphere"
          ? [p.radius, p.radius, p.radius]
          : p.kind === "cone"
            ? [Math.max(p.radiusBottom, p.radiusTop), Math.max(p.radiusBottom, p.radiusTop), p.height / 2]
            : [p.radius, p.radius, p.height / 2];
    // Rotations can swap extents — use the largest half-extent on every axis when rotated.
    const rotated = p.rotation.some((r) => Math.abs(r) % 360 > 0.01);
    const h = rotated ? [0, 1, 2].map(() => Math.max(...half)) : half;
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], p.position[i] - h[i]);
      max[i] = Math.max(max[i], p.position[i] + h[i]);
    }
  }
  return { min, max, size: max.map((m, i) => m - min[i]) };
}

// ── Mass properties (computed from the CSG solids in cad-geometry.ts) ──

export interface MassProperties {
  totalMassG: number;
  printedMassG: number;
  componentMassG: number;
  /** [x, y, z] in mm, same frame as the spec. */
  centerOfMass: [number, number, number];
  parts: { id: string; name: string; component: boolean; volumeCm3: number; massG: number }[];
}

/** Analytic volume (mm³) of a primitive, before boolean cuts. */
function primitiveVolume(p: BasicPart): number {
  switch (p.kind) {
    case "box":
      return p.size[0] * p.size[1] * p.size[2];
    case "shell": {
      const [x, y, z] = p.size;
      const inner = p.openTop ? (x - 2 * p.wall) * (y - 2 * p.wall) * (z - p.wall) : (x - 2 * p.wall) * (y - 2 * p.wall) * (z - 2 * p.wall);
      return Math.max(0, x * y * z - Math.max(0, inner));
    }
    case "cylinder":
      return Math.PI * p.radius ** 2 * p.height;
    case "tube":
      return Math.PI * Math.max(0, p.radius ** 2 - p.innerRadius ** 2) * p.height;
    case "cone":
      return (Math.PI * p.height * (p.radiusBottom ** 2 + p.radiusBottom * p.radiusTop + p.radiusTop ** 2)) / 3;
    case "sphere":
      return (4 / 3) * Math.PI * p.radius ** 3;
  }
}

/** Centroid of a primitive in the spec frame (rotation applied to the local offset only). */
function primitiveCentroid(p: BasicPart): [number, number, number] {
  const [ox, oy, oz] = p.offset ?? [0, 0, 0];
  const r = p.rotation.map((d) => (d * Math.PI) / 180);
  // X, then Y, then Z rotation of the local offset (OpenSCAD order).
  const y1 = oy * Math.cos(r[0]) - oz * Math.sin(r[0]);
  const z1 = oy * Math.sin(r[0]) + oz * Math.cos(r[0]);
  const x2 = ox * Math.cos(r[1]) + z1 * Math.sin(r[1]);
  const z2 = -ox * Math.sin(r[1]) + z1 * Math.cos(r[1]);
  const x3 = x2 * Math.cos(r[2]) - y1 * Math.sin(r[2]);
  const y3 = x2 * Math.sin(r[2]) + y1 * Math.cos(r[2]);
  return [p.position[0] + x3, p.position[1] + y3, p.position[2] + z2];
}

/**
 * Fast analytic mass estimate (no mesh booleans): primitive volumes, cuts assumed fully inside
 * material. Cheap enough for the server request path; the 3D viewer computes the exact value
 * from the CSG solids (cad-geometry.ts → computeMassProperties).
 */
export function estimateMassProperties(spec: CadSpec): MassProperties {
  const density = MATERIAL_DENSITY[spec.material];
  const fill = fillFactor(spec);
  const declared = new Map(spec.parts.map((p) => [p.id, p.mass]));
  const sum: [number, number, number] = [0, 0, 0];
  let total = 0;
  let printed = 0;
  let components = 0;
  const parts: MassProperties["parts"] = [];

  for (const p of expandSpec(spec)) {
    const volumeCm3 = primitiveVolume(p) / 1000;
    const sign = p.operation === "subtract" ? -1 : 1;
    const massG = p.component ? (declared.get(p.id) ?? volumeCm3) : sign * (declared.get(p.id) ?? volumeCm3 * density * fill);
    const c = primitiveCentroid(p);
    for (let i = 0; i < 3; i++) sum[i] += c[i] * massG;
    total += massG;
    if (p.component) components += massG;
    else printed += massG;
    if (p.operation === "add") parts.push({ id: p.id, name: p.name, component: p.component, volumeCm3, massG });
  }

  const safeTotal = Math.max(total, 1e-9);
  return {
    totalMassG: Math.max(0, total),
    printedMassG: Math.max(0, printed),
    componentMassG: components,
    centerOfMass: [sum[0] / safeTotal, sum[1] / safeTotal, sum[2] / safeTotal],
    parts,
  };
}

/** Files added to the project tree for a CAD spec. */
export function cadFilesFromSpec(spec: CadSpec, mass?: MassProperties): { path: string; content: string }[] {
  const slug = cadSlug(spec.name);
  const { size } = approximateBounds(spec);
  const printed = spec.parts.filter((p) => p.operation === "add" && !p.component && p.kind !== "screwHole");
  const components = spec.parts.filter((p) => p.component);
  const cuts = spec.parts.filter((p) => p.operation === "subtract" || p.kind === "screwHole");
  const fasteners = spec.parts.filter((p): p is Extract<CadPart, { kind: "screwHole" | "boss" }> => p.kind === "screwHole" || p.kind === "boss");

  const readme = [
    `# ${spec.name}`,
    "",
    spec.description,
    "",
    `- Dimensões aproximadas: ${size.map((s) => s.toFixed(1)).join(" × ")} mm`,
    `- Material: ${spec.material} · infill ${Math.round(spec.infill * 100)}% · folga de encaixe ${spec.tolerance} mm por lado`,
    `- ${printed.length} peças impressas · ${components.length} componentes · ${cuts.length} recortes`,
    ...(mass
      ? [
          `- Massa estimada: **${mass.totalMassG.toFixed(1)} g** (impresso ${mass.printedMassG.toFixed(1)} g + componentes ${mass.componentMassG.toFixed(1)} g)`,
          `- Centro de massa: **[${mass.centerOfMass.map((c) => c.toFixed(1)).join(", ")}] mm**`,
        ]
      : []),
    "",
    "## Arquivos",
    "",
    `- \`${slug}.cad.json\` — especificação (fonte de verdade, lida pelo visualizador 3D)`,
    `- \`${slug}.scad\` — modelo paramétrico OpenSCAD (F6 → Export STL)`,
    `- \`${slug}-top.dxf\` — vista superior para corte a laser/CNC`,
    "- STL — baixe pela aba **Carcaça 3D** do Aetheron OS (só peças impressas)",
    "",
    ...(fasteners.length > 0
      ? [
          "## Fixadores",
          "",
          "| Peça | Parafuso | Tipo | Ø furo (mm) |",
          "| --- | --- | --- | --- |",
          ...fasteners.map((p) => {
            const s = SCREW_TABLE[p.screw];
            const d = p.style === "tap" ? s.tap : p.style === "insert" ? s.insert : s.clearance;
            return `| ${p.name} | ${p.screw} | ${p.kind === "boss" ? `torre (${p.style})` : p.style} | ${d} |`;
          }),
          "",
        ]
      : []),
    ...(mass
      ? [
          "## Massa por peça",
          "",
          "| Peça | Volume (cm³) | Massa (g) |",
          "| --- | --- | --- |",
          ...mass.parts.map((p) => `| ${p.name}${p.component ? " *(componente)*" : ""} | ${p.volumeCm3.toFixed(2)} | ${p.massG.toFixed(1)} |`),
          "",
        ]
      : []),
  ].join("\n");

  return [
    { path: `hardware/${slug}.cad.json`, content: JSON.stringify(spec, null, 2) },
    { path: `hardware/${slug}.scad`, content: toOpenSCAD(spec) },
    { path: `hardware/${slug}-top.dxf`, content: toDXF(spec) },
    { path: "hardware/README.md", content: readme },
  ];
}

/** Finds and parses the CAD spec inside a project's files (first valid `*.cad.json`). */
export function findCadSpec(files: { path: string; content: string }[]): { path: string; spec: CadSpec } | null {
  for (const file of files) {
    if (!file.path.endsWith(".cad.json")) continue;
    try {
      const parsed = cadSpecSchema.safeParse(JSON.parse(file.content));
      if (parsed.success) return { path: file.path, spec: parsed.data };
    } catch {
      /* invalid JSON — keep looking */
    }
  }
  return null;
}
