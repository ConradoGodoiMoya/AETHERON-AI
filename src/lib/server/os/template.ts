import "server-only";
import { languageFor } from "@/lib/os/files";
import type { OsBlueprint, OsFile } from "@/lib/os/types";

/**
 * Reference project used in demonstration mode (no AI key configured): a complete,
 * coherent gym-management SaaS that exercises every part of the canvas.
 */
export function buildTemplateProject(prompt: string): { blueprint: OsBlueprint; files: OsFile[] } {
  const blueprint: OsBlueprint = {
    name: "PulseFit",
    description: `Gestão de academia — gerado a partir de: "${prompt.slice(0, 120)}"`,
    entities: [
      { name: "members", fields: ["id uuid", "full_name text", "email text", "plan_id uuid", "status text", "joined_at date"] },
      { name: "plans", fields: ["id uuid", "name text", "price_cents int", "duration_days int"] },
      { name: "check_ins", fields: ["id uuid", "member_id uuid", "checked_at timestamptz"] },
    ],
    screens: ["Painel", "Alunos", "Planos", "Check-ins"],
    roles: ["admin", "recepção"],
  };

  const raw: Record<string, string> = {
    "package.json": JSON.stringify(
      {
        name: "pulsefit",
        private: true,
        scripts: { dev: "next dev", build: "next build", start: "next start" },
        dependencies: {
          next: "14.2.35",
          react: "18.3.1",
          "react-dom": "18.3.1",
          "@supabase/ssr": "^0.5.1",
          "@supabase/supabase-js": "^2.45.4",
          zustand: "^4.5.5",
          zod: "^3.23.8",
        },
        devDependencies: {
          typescript: "^5.6.3",
          "@types/react": "^18.3.11",
          "@types/node": "^20.16.11",
          tailwindcss: "^3.4.14",
          postcss: "^8.4.47",
          autoprefixer: "^10.4.20",
        },
      },
      null,
      2,
    ),

    "tsconfig.json": JSON.stringify(
      {
        compilerOptions: {
          target: "ES2020",
          lib: ["dom", "dom.iterable", "esnext"],
          strict: true,
          noEmit: true,
          module: "esnext",
          moduleResolution: "bundler",
          jsx: "preserve",
          isolatedModules: true,
          esModuleInterop: true,
          skipLibCheck: true,
          plugins: [{ name: "next" }],
          paths: { "@/*": ["./*"] },
        },
        include: ["next-env.d.ts", "**/*.ts", "**/*.tsx"],
        exclude: ["node_modules"],
      },
      null,
      2,
    ),

    "next.config.mjs": "/** @type {import('next').NextConfig} */\nexport default { reactStrictMode: true };\n",

    "tailwind.config.ts": [
      'import type { Config } from "tailwindcss";',
      "",
      "export default {",
      '  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],',
      "  theme: { extend: { colors: { void: \"#08090C\", panel: \"#0F1117\", rim: \"#1E1B4B\", aether: \"#8B5CF6\" } } },",
      "} satisfies Config;",
      "",
    ].join("\n"),

    "postcss.config.mjs": "export default { plugins: { tailwindcss: {}, autoprefixer: {} } };\n",

    ".env.example": "NEXT_PUBLIC_SUPABASE_URL=\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\n",

    "supabase/migrations/0001_pulsefit.sql": `-- PulseFit — schema com isolamento por academia (dono = auth.uid())
create extension if not exists pgcrypto;

create table public.plans (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null,
  price_cents    integer not null check (price_cents >= 0),
  duration_days  integer not null check (duration_days > 0),
  created_at     timestamptz not null default now()
);

create table public.members (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  plan_id     uuid references public.plans (id) on delete set null,
  full_name   text not null,
  email       text not null,
  status      text not null default 'active' check (status in ('active', 'paused', 'cancelled')),
  joined_at   date not null default current_date,
  created_at  timestamptz not null default now()
);
create index members_owner_idx on public.members (owner_id);

create table public.check_ins (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  member_id   uuid not null references public.members (id) on delete cascade,
  checked_at  timestamptz not null default now()
);
create index check_ins_member_idx on public.check_ins (member_id, checked_at desc);

alter table public.plans     enable row level security;
alter table public.members   enable row level security;
alter table public.check_ins enable row level security;

create policy plans_owner on public.plans for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy members_owner on public.members for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy check_ins_owner on public.check_ins for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
`,

    "lib/supabase/server.ts": `import { cookies } from "next/headers";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

type CookieToSet = { name: string; value: string; options: CookieOptions };

export function createClient() {
  const store = cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet: CookieToSet[]) => {
        try {
          toSet.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* server component: middleware refreshes the session */
        }
      },
    },
  });
}
`,

    "lib/supabase/client.ts": `"use client";
import { createBrowserClient } from "@supabase/ssr";

export const createClient = () =>
  createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
`,

    "middleware.ts": `import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

type CookieToSet = { name: string; value: string; options: CookieOptions };

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet: CookieToSet[]) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && !request.nextUrl.pathname.startsWith("/login") && !request.nextUrl.pathname.startsWith("/api")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
`,

    "app/globals.css": "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\nbody { background: #08090C; color: #e4e4e7; }\n",

    "app/layout.tsx": `import "./globals.css";

export const metadata = { title: "PulseFit" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  );
}
`,

    "app/login/page.tsx": `"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function submit(form: FormData) {
    const { error } = await createClient().auth.signInWithPassword({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    if (error) return setError(error.message);
    router.replace("/");
  }

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <form action={submit} className="w-full max-w-sm space-y-3 rounded-2xl border border-rim bg-panel/80 p-6 backdrop-blur">
        <h1 className="text-lg font-semibold">PulseFit</h1>
        <input name="email" type="email" required placeholder="E-mail" className="w-full rounded-lg border border-rim bg-void px-3 py-2" />
        <input name="password" type="password" required placeholder="Senha" className="w-full rounded-lg border border-rim bg-void px-3 py-2" />
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button className="w-full rounded-lg bg-aether py-2 font-medium text-white">Entrar</button>
      </form>
    </main>
  );
}
`,

    "app/(app)/layout.tsx": `import Link from "next/link";

const NAV = [
  { href: "/", label: "Painel" },
  { href: "/members", label: "Alunos" },
  { href: "/plans", label: "Planos" },
  { href: "/check-ins", label: "Check-ins" },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-rim bg-panel/70 p-4 md:w-56 md:border-b-0 md:border-r">
        <p className="mb-4 font-semibold tracking-widest text-aether">PULSEFIT</p>
        <nav className="flex gap-2 md:flex-col">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="rounded-lg px-3 py-2 text-sm text-zinc-300 hover:bg-aether/15">
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}
`,

    "app/(app)/page.tsx": `import { createClient } from "@/lib/supabase/server";

export default async function Dashboard() {
  const supabase = createClient();
  const [{ count: members }, { count: checkIns }] = await Promise.all([
    supabase.from("members").select("*", { count: "exact", head: true }).eq("status", "active"),
    supabase.from("check_ins").select("*", { count: "exact", head: true }).gte("checked_at", new Date(Date.now() - 864e5).toISOString()),
  ]);

  return (
    <section className="grid gap-4 sm:grid-cols-2">
      <div className="rounded-2xl border border-rim bg-panel/80 p-5">
        <p className="text-xs uppercase tracking-widest text-zinc-500">Alunos ativos</p>
        <p className="mt-2 text-3xl font-semibold">{members ?? 0}</p>
      </div>
      <div className="rounded-2xl border border-rim bg-panel/80 p-5">
        <p className="text-xs uppercase tracking-widest text-zinc-500">Check-ins (24h)</p>
        <p className="mt-2 text-3xl font-semibold">{checkIns ?? 0}</p>
      </div>
    </section>
  );
}
`,

    "app/(app)/members/page.tsx": `import { createClient } from "@/lib/supabase/server";

export default async function MembersPage() {
  const { data: members } = await createClient()
    .from("members")
    .select("id, full_name, email, status, plans(name)")
    .order("full_name");

  return (
    <section className="space-y-4">
      <h1 className="text-xl font-semibold">Alunos</h1>
      <ul className="divide-y divide-rim rounded-2xl border border-rim bg-panel/80">
        {(members ?? []).map((m) => (
          <li key={m.id} className="flex items-center justify-between px-4 py-3 text-sm">
            <span>{m.full_name}<span className="ml-2 text-zinc-500">{m.email}</span></span>
            <span className="text-aether">{m.status}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
`,

    "app/api/members/route.ts": `import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { memberSchema } from "@/lib/validation/member";

export async function GET() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data, error } = await supabase.from("members").select("*").order("full_name");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = memberSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const { data, error } = await supabase.from("members").insert(parsed.data).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}
`,

    "app/api/check-ins/route.ts": `import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = z.object({ member_id: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "member_id inválido" }, { status: 400 });
  const { data, error } = await supabase.from("check_ins").insert(parsed.data).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}
`,

    "lib/validation/member.ts": `import { z } from "zod";

/** Single source of truth for member input — used by the API route and the forms. */
export const memberSchema = z.object({
  full_name: z.string().min(2).max(120),
  email: z.string().email(),
  plan_id: z.string().uuid().nullable().optional(),
});

export type MemberInput = z.infer<typeof memberSchema>;
`,

    "lib/store/app-store.ts": `"use client";
import { create } from "zustand";

interface AppState {
  sidebarOpen: boolean;
  activeGymId: string | null;
  toggleSidebar: () => void;
  setActiveGym: (id: string | null) => void;
}

/** Global UI/session state shared by the app shell and pages. */
export const useAppStore = create<AppState>()((set) => ({
  sidebarOpen: true,
  activeGymId: null,
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setActiveGym: (activeGymId) => set({ activeGymId }),
}));
`,

    "README.md": `# PulseFit

Gestão de academia gerada pelo **Aetheron OS**.

1. \`npm install\`
2. Crie um projeto Supabase e rode \`supabase/migrations/0001_pulsefit.sql\`
3. Copie \`.env.example\` para \`.env.local\` e preencha
4. \`npm run dev\`
`,

    "preview.html": PREVIEW_HTML,
  };

  return {
    blueprint,
    files: Object.entries(raw).map(([path, content]) => ({ path, language: languageFor(path), content })),
  };
}

/**
 * Reference hardware for simulation mode: a 4-wheel rover chassis with an open-top hull,
 * motor mounts, camera mast and the usual cut-outs. Raw input — validated by cadSpecSchema.
 */
export function buildRoverCadSpec(): unknown {
  const hull = { L: 200, W: 130, H: 55, wall: 3 };
  const wheelX = 70;
  const wheelY = hull.W / 2 + 16;
  const wheels = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sy) => ({
      id: `roda-${sx > 0 ? "d" : "t"}${sy > 0 ? "e" : "d"}`,
      name: `Roda ${sx > 0 ? "dianteira" : "traseira"} ${sy > 0 ? "esquerda" : "direita"}`,
      kind: "tube",
      radius: 32,
      innerRadius: 4,
      height: 24,
      position: [sx * wheelX, sy * wheelY, 18],
      rotation: [90, 0, 0],
      color: "#18181B",
    })),
  );
  const motorMounts = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sy) => ({
      id: `suporte-motor-${sx > 0 ? "d" : "t"}${sy > 0 ? "e" : "d"}`,
      name: "Suporte de motor N20",
      kind: "box",
      size: [26, 8, 22],
      position: [sx * wheelX, sy * (hull.W / 2 + 4), 22],
      color: "#6D28D9",
    })),
  );
  const axleHoles = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sy) => ({
      id: `furo-eixo-${sx > 0 ? "d" : "t"}${sy > 0 ? "e" : "d"}`,
      name: "Furo do eixo",
      kind: "cylinder",
      operation: "subtract",
      radius: 2.2,
      height: 40,
      position: [sx * wheelX, sy * (hull.W / 2), 18],
      rotation: [90, 0, 0],
    })),
  );
  const mountingHoles = [
    [-80, -45],
    [80, -45],
    [-80, 45],
    [80, 45],
  ].map(([x, y], i) => ({
    id: `furo-m3-${i + 1}`,
    name: "Furo M3 de fixação",
    kind: "screwHole",
    screw: "M3",
    style: "clearance",
    depth: 12,
    position: [x, y, 7.5], // through the hull floor (z 6–9)
  }));
  // Heat-set insert bosses for the electronics tray, standing on the hull floor (top at z 9).
  const bosses = [
    [-55, -32],
    [55, -32],
    [-55, 32],
    [55, 32],
  ].map(([x, y], i) => ({
    id: `torre-m3-${i + 1}`,
    name: "Torre M3 (inserto)",
    kind: "boss",
    screw: "M3",
    style: "insert",
    height: 10,
    position: [x, y, 14],
    color: "#7C3AED",
  }));
  // Reference components: weighed and shown, never printed.
  const components = [
    { id: "bateria-1", name: "Bateria 18650", kind: "cylinder", radius: 9.25, height: 65, position: [-35, -12, 21], rotation: [0, 90, 0], color: "#16A34A", component: true, mass: 46 },
    { id: "bateria-2", name: "Bateria 18650", kind: "cylinder", radius: 9.25, height: 65, position: [-35, 12, 21], rotation: [0, 90, 0], color: "#16A34A", component: true, mass: 46 },
    { id: "esp32", name: "Placa ESP32 DevKit", kind: "box", size: [52, 28, 8], position: [40, 0, 23], color: "#0EA5E9", component: true, mass: 10 },
    { id: "driver", name: "Driver de motor TB6612", kind: "box", size: [20, 20, 6], position: [5, 0, 22], color: "#DC2626", component: true, mass: 4 },
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].map((sy) => ({
        id: `motor-${sx > 0 ? "d" : "t"}${sy > 0 ? "e" : "d"}`,
        name: "Motor N20",
        kind: "box",
        size: [12, 24, 10],
        position: [sx * 70, sy * 50, 22],
        color: "#A1A1AA",
        component: true,
        mass: 10,
      })),
    ),
  ];
  const vents = [-30, -15, 0, 15, 30].map((x, i) => ({
    id: `ventilacao-${i + 1}`,
    name: "Rasgo de ventilação",
    kind: "box",
    operation: "subtract",
    size: [6, 50, 12],
    position: [x, 0, 7.5],
  }));

  return {
    name: "Chassi Rover R1",
    description: "Chassi de robô explorador 4x4 impresso em 3D: casco aberto para eletrônica, suportes de motor N20, mastro de câmera e rodas de 64 mm.",
    material: "PETG",
    tolerance: 0.3,
    infill: 0.3,
    parts: [
      {
        id: "casco",
        name: "Casco principal",
        kind: "shell",
        size: [hull.L, hull.W, hull.H],
        wall: hull.wall,
        openTop: true,
        position: [0, 0, hull.H / 2 + 6],
        color: "#8B5CF6",
      },
      { id: "para-choque", name: "Para-choque frontal", kind: "box", size: [8, hull.W - 10, 18], position: [hull.L / 2 + 4, 0, 18], color: "#A78BFA" },
      { id: "mastro", name: "Mastro da câmera", kind: "tube", radius: 7, innerRadius: 4.5, height: 60, position: [hull.L / 2 - 25, 0, hull.H + 36], color: "#C4B5FD" },
      { id: "camera", name: "Módulo de câmera", kind: "box", size: [24, 34, 22], position: [hull.L / 2 - 25, 0, hull.H + 76], color: "#27272A", component: true, mass: 18 },
      { id: "lente", name: "Lente", kind: "cylinder", radius: 6, height: 6, position: [hull.L / 2 - 12, 0, hull.H + 76], rotation: [0, 90, 0], color: "#38BDF8" },
      { id: "antena", name: "Antena", kind: "cone", radiusBottom: 3, radiusTop: 0.8, height: 45, position: [-hull.L / 2 + 20, hull.W / 2 - 18, hull.H + 28], color: "#E4E4E7" },
      ...wheels,
      ...motorMounts,
      ...axleHoles,
      ...mountingHoles,
      ...bosses,
      ...components,
      ...vents,
      { id: "passa-cabo", name: "Passa-cabo traseiro", kind: "cylinder", operation: "subtract", radius: 7, height: 20, position: [-hull.L / 2, 0, 30], rotation: [0, 90, 0] },
    ],
  };
}

/** Firmware for the reference rover: TB6612 driver (STBY cut by the E-stop), 2 PWM channels, 2 sensors. */
export function buildRoverFirmwareSpec(): unknown {
  return {
    name: "Rover R1",
    board: "esp32dev",
    topicRoot: "aetheron/rover-r1",
    telemetryIntervalMs: 1000,
    commandTimeoutMs: 1500,
    watchdogTimeoutS: 8,
    estop: { pin: 27, contact: "NC", debounceMs: 30 },
    outputs: [
      { name: "motor_left", pin: 25, kind: "pwm", safeLevel: 0 },
      { name: "motor_right", pin: 26, kind: "pwm", safeLevel: 0 },
      { name: "dir_left", pin: 32, kind: "digital", safeLevel: 0 },
      { name: "dir_right", pin: 33, kind: "digital", safeLevel: 0 },
      { name: "driver_stby", pin: 14, kind: "digital", safeLevel: 0, estopCut: true },
      { name: "status_led", pin: 2, kind: "digital", safeLevel: 0 },
      { name: "cooling_fan", pin: 4, kind: "pwm", safeLevel: 0 },
    ],
    i2c: { sda: 21, scl: 22, frequencyHz: 400000 },
    sensors: [
      // ADC 0–4095 over a 1:2 divider at 3.3 V full scale → millivolts.
      { name: "battery_mv", pin: 35, kind: "analog", scale: 1.6117 },
      { name: "bumper", pin: 13, kind: "digital" },
      // TMP102 at 0x48: 12-bit temperature left-aligned in 2 bytes, 0.0625 °C/LSB → raw × 0.00390625.
      { name: "motor_temp_c", kind: "i2c", address: 0x48, register: 0, bytes: 2, signed: true, scale: 0.00390625 },
    ],
    controlLoops: [
      // Reverse acting: the fan speeds up as the motor temperature rises above 45 °C.
      { name: "motor_cooling", sensor: "motor_temp_c", output: "cooling_fan", setpoint: 45, kp: 18, ki: 0.6, kd: 0, rateHz: 10, outputMin: 0, outputMax: 255, reverse: true },
    ],
  };
}

const PREVIEW_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>PulseFit · Preview</title>
<script src="https://cdn.tailwindcss.com/3.4.17"></script>
<script src="https://unpkg.com/react@18.3.1/umd/react.production.min.js"></script>
<script src="https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js"></script>
<script src="https://unpkg.com/@babel/standalone@7.26.4/babel.min.js"></script>
<style>
  body { background: #08090C; color: #e4e4e7; font-family: Inter, ui-sans-serif, system-ui, sans-serif; }
  .glass { background: rgba(15,17,23,.75); border: 1px solid #1E1B4B; backdrop-filter: blur(16px); }
</style>
</head>
<body>
<div id="root"></div>
<script type="text/babel">
const { useState, useMemo } = React;

const PLANS = [
  { id: "p1", name: "Mensal", price: 129, days: 30 },
  { id: "p2", name: "Trimestral", price: 339, days: 90 },
  { id: "p3", name: "Anual", price: 1190, days: 365 },
];

const INITIAL = [
  { id: 1, name: "Ana Souza", email: "ana@exemplo.com", plan: "p1", status: "active", checkins: [5, 3, 4, 6, 2, 5, 4] },
  { id: 2, name: "Bruno Lima", email: "bruno@exemplo.com", plan: "p3", status: "active", checkins: [2, 4, 3, 5, 4, 1, 3] },
  { id: 3, name: "Carla Dias", email: "carla@exemplo.com", plan: "p2", status: "paused", checkins: [0, 1, 0, 2, 0, 0, 1] },
  { id: 4, name: "Diego Rocha", email: "diego@exemplo.com", plan: "p1", status: "active", checkins: [6, 5, 6, 4, 5, 6, 5] },
];

const DAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const brl = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function Stat({ label, value, hint }) {
  return (
    <div className="glass rounded-2xl p-4">
      <p className="text-[11px] uppercase tracking-[0.18em] text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {hint && <p className="text-xs text-violet-300">{hint}</p>}
    </div>
  );
}

function Dashboard({ members }) {
  const active = members.filter((m) => m.status === "active");
  const revenue = active.reduce((sum, m) => sum + PLANS.find((p) => p.id === m.plan).price, 0);
  const byDay = DAYS.map((_, i) => members.reduce((s, m) => s + m.checkins[i], 0));
  const max = Math.max(...byDay, 1);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Alunos ativos" value={active.length} hint={members.length + " cadastrados"} />
        <Stat label="Receita recorrente" value={brl(revenue)} hint="mensal estimada" />
        <Stat label="Check-ins na semana" value={byDay.reduce((a, b) => a + b, 0)} />
      </div>
      <div className="glass rounded-2xl p-4">
        <p className="mb-3 text-sm font-medium">Frequência semanal</p>
        <div className="flex h-40 items-end gap-2">
          {byDay.map((v, i) => (
            <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <div className="w-full flex-1 flex flex-col justify-end">
                <div className="w-full rounded-t-md bg-gradient-to-t from-violet-700 to-violet-400" style={{ height: (v / max) * 100 + "%" }} />
              </div>
              <span className="text-[10px] text-zinc-500">{DAYS[i]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Members({ members, setMembers }) {
  const [query, setQuery] = useState("");
  const [form, setForm] = useState({ name: "", email: "", plan: "p1" });
  const filtered = useMemo(
    () => members.filter((m) => (m.name + m.email).toLowerCase().includes(query.toLowerCase())),
    [members, query],
  );

  function add(e) {
    e.preventDefault();
    if (!form.name || !form.email) return;
    setMembers([...members, { id: Date.now(), ...form, status: "active", checkins: [0, 0, 0, 0, 0, 0, 0] }]);
    setForm({ name: "", email: "", plan: "p1" });
  }

  function toggle(id) {
    setMembers(members.map((m) => (m.id === id ? { ...m, status: m.status === "active" ? "paused" : "active" } : m)));
  }

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="glass grid gap-2 rounded-2xl p-4 sm:grid-cols-4">
        <input className="rounded-lg border border-[#1E1B4B] bg-[#08090C] px-3 py-2 text-sm" placeholder="Nome" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="rounded-lg border border-[#1E1B4B] bg-[#08090C] px-3 py-2 text-sm" placeholder="E-mail" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <select className="rounded-lg border border-[#1E1B4B] bg-[#08090C] px-3 py-2 text-sm" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })}>
          {PLANS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button className="rounded-lg bg-violet-500 px-3 py-2 text-sm font-medium text-white hover:bg-violet-600">Matricular</button>
      </form>
      <input className="w-full rounded-lg border border-[#1E1B4B] bg-[#0F1117] px-3 py-2 text-sm" placeholder="Buscar aluno…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul className="glass divide-y divide-[#1E1B4B] rounded-2xl">
        {filtered.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <div>
              <p className="font-medium">{m.name}</p>
              <p className="text-xs text-zinc-500">{m.email} · {PLANS.find((p) => p.id === m.plan).name}</p>
            </div>
            <button onClick={() => toggle(m.id)} className={"rounded-full px-3 py-1 text-xs " + (m.status === "active" ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300")}>
              {m.status === "active" ? "Ativo" : "Pausado"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Plans() {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {PLANS.map((p) => (
        <div key={p.id} className="glass rounded-2xl p-5">
          <p className="text-sm text-zinc-400">{p.name}</p>
          <p className="mt-1 text-2xl font-semibold">{brl(p.price)}</p>
          <p className="text-xs text-violet-300">{p.days} dias de acesso</p>
        </div>
      ))}
    </div>
  );
}

function App() {
  const [tab, setTab] = useState("Painel");
  const [members, setMembers] = useState(INITIAL);
  const tabs = ["Painel", "Alunos", "Planos"];
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="glass flex items-center gap-2 overflow-x-auto p-3 md:w-52 md:flex-col md:items-stretch md:border-r">
        <p className="mr-3 font-semibold tracking-[0.3em] text-violet-400 md:mb-4 md:mr-0">PULSEFIT</p>
        {tabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={"rounded-lg px-3 py-2 text-left text-sm " + (tab === t ? "bg-violet-500/20 text-white ring-1 ring-violet-500/40" : "text-zinc-400 hover:text-white")}>
            {t}
          </button>
        ))}
      </aside>
      <main className="flex-1 space-y-4 p-4 sm:p-6">
        <h1 className="text-xl font-semibold">{tab}</h1>
        {tab === "Painel" && <Dashboard members={members} />}
        {tab === "Alunos" && <Members members={members} setMembers={setMembers} />}
        {tab === "Planos" && <Plans />}
      </main>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
</script>
</body>
</html>
`;
