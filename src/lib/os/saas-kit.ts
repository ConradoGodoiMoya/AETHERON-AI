/**
 * AETHERON OS · Kit base de todo SaaS gerado.
 *
 * A infraestrutura crítica não é escrita pela IA a cada geração: autenticação, isolamento por
 * organização com RLS, Stripe idempotente, cotas, segurança e componentes de UI vêm deste kit fixo,
 * que é compilado e testado. A IA escreve apenas o domínio do cliente (tabelas, validação, ações,
 * telas e protótipo) sobre as APIs descritas em SAAS_KIT_GUIDE.
 */

export interface KitFile {
  path: string;
  content: string;
}

const PACKAGE_JSON = JSON.stringify(
  {
    name: "saas-aetheron",
    version: "0.1.0",
    private: true,
    scripts: { dev: "next dev", build: "next build", start: "next start", typecheck: "tsc --noEmit", postinstall: "prisma generate" },
    dependencies: {
      "@hookform/resolvers": "^3.9.0",
      "@prisma/client": "^5.20.0",
      "@radix-ui/react-label": "^2.1.0",
      "@radix-ui/react-slot": "^1.1.0",
      "@supabase/ssr": "^0.5.1",
      "@supabase/supabase-js": "^2.45.4",
      "class-variance-authority": "^0.7.0",
      clsx: "^2.1.1",
      "lucide-react": "^0.453.0",
      next: "^14.2.35",
      react: "18.3.1",
      "react-dom": "18.3.1",
      "react-hook-form": "^7.53.0",
      "server-only": "^0.0.1",
      stripe: "17.7.0",
      "tailwind-merge": "^2.5.4",
      zod: "^3.23.8",
      zustand: "^4.5.5",
    },
    devDependencies: {
      "@types/node": "^20.16.11",
      "@types/react": "^18.3.11",
      "@types/react-dom": "^18.3.1",
      autoprefixer: "^10.4.20",
      postcss: "^8.4.47",
      prisma: "^5.20.0",
      tailwindcss: "^3.4.14",
      typescript: "~5.6.3",
    },
  },
  null,
  2,
);

const TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      lib: ["dom", "dom.iterable", "esnext"],
      allowJs: false,
      skipLibCheck: true,
      strict: true,
      noEmit: true,
      esModuleInterop: true,
      module: "esnext",
      moduleResolution: "bundler",
      resolveJsonModule: true,
      isolatedModules: true,
      jsx: "preserve",
      incremental: true,
      plugins: [{ name: "next" }],
      paths: { "@/*": ["./*"] },
    },
    include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
    exclude: ["node_modules", "supabase"],
  },
  null,
  2,
);

const NEXT_CONFIG = String.raw`/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.stripe.com; frame-src https://js.stripe.com https://checkout.stripe.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://checkout.stripe.com" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
`;

const ENV_EXAMPLE = String.raw`# Supabase (Project Settings → API)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Prisma: conexões do banco do Supabase (Project Settings → Database)
DATABASE_URL=
DIRECT_URL=

# Stripe (Developers → API keys / Webhooks)
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=

# Endereço público do app
NEXT_PUBLIC_APP_URL=http://localhost:3000
`;

const BASE_MIGRATION = String.raw`-- Base multi-organização do kit: organizações, papéis, assinaturas, cotas e eventos Stripe.
-- Toda tabela de domínio deve ter organization_id e políticas usando is_member()/has_role().

create type public.member_role as enum ('owner', 'admin', 'member', 'viewer');

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (user_id, organization_id)
);
create index memberships_org_idx on public.memberships (organization_id);

create table public.subscriptions (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  status text not null default 'inactive',
  plan text not null default 'free',
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

create table public.usage_counters (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  metric text not null,
  period_start date not null default date_trunc('month', now())::date,
  used integer not null default 0 check (used >= 0),
  primary key (organization_id, metric, period_start)
);

create table public.stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null default now()
);

-- Funções de acesso (search_path fixo para evitar sequestro de objetos).
create function public.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships m where m.organization_id = p_org and m.user_id = auth.uid());
$$;

create function public.has_role(p_org uuid, p_roles public.member_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships m where m.organization_id = p_org and m.user_id = auth.uid() and m.role = any (p_roles));
$$;

create function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger organizations_updated_at before update on public.organizations for each row execute function public.set_updated_at();

-- Cada novo usuário recebe a própria organização, como owner.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  insert into public.organizations (name) values (coalesce(split_part(new.email, '@', 1), 'Minha organização')) returning id into v_org;
  insert into public.memberships (user_id, organization_id, role) values (new.id, v_org, 'owner');
  insert into public.subscriptions (organization_id) values (v_org);
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Consumo atômico de cota: a trava de linha serializa requisições concorrentes da mesma organização.
create function public.consume_quota(p_org uuid, p_metric text, p_limit integer, p_amount integer default 1) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_used integer;
  v_period date := date_trunc('month', now())::date;
begin
  if not public.is_member(p_org) then
    raise exception 'forbidden';
  end if;
  insert into public.usage_counters (organization_id, metric, period_start) values (p_org, p_metric, v_period)
  on conflict do nothing;
  select used into v_used from public.usage_counters
   where organization_id = p_org and metric = p_metric and period_start = v_period
   for update;
  if v_used + p_amount > p_limit then
    raise exception 'quota_exceeded';
  end if;
  update public.usage_counters set used = v_used + p_amount
   where organization_id = p_org and metric = p_metric and period_start = v_period;
  return v_used + p_amount;
end;
$$;

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_counters enable row level security;
alter table public.stripe_events enable row level security;

create policy organizations_select on public.organizations for select using (public.is_member(id));
create policy organizations_update on public.organizations for update using (public.has_role(id, array['owner', 'admin']::public.member_role[]));
create policy memberships_select on public.memberships for select using (user_id = auth.uid() or public.is_member(organization_id));
create policy memberships_manage on public.memberships for all using (public.has_role(organization_id, array['owner']::public.member_role[])) with check (public.has_role(organization_id, array['owner']::public.member_role[]));
create policy subscriptions_select on public.subscriptions for select using (public.is_member(organization_id));
create policy usage_select on public.usage_counters for select using (public.is_member(organization_id));
-- subscriptions e stripe_events só são escritas pela service role (webhook); stripe_events não tem política de leitura.

revoke all on function public.consume_quota(uuid, text, integer, integer) from public, anon;
grant execute on function public.consume_quota(uuid, text, integer, integer) to authenticated;
`;

const PRISMA_SCHEMA = String.raw`// Modelo tipado para código de servidor confiável (rotinas administrativas, relatórios).
// Leituras e escritas do usuário usam o cliente Supabase da sessão, para que o RLS se aplique.
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}

model Organization {
  id        String   @id @default(uuid()) @db.Uuid
  name      String
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt DateTime @default(now()) @map("updated_at") @db.Timestamptz

  @@map("organizations")
}

model Subscription {
  organizationId       String    @id @map("organization_id") @db.Uuid
  stripeCustomerId     String?   @unique @map("stripe_customer_id")
  stripeSubscriptionId String?   @unique @map("stripe_subscription_id")
  status               String    @default("inactive")
  plan                 String    @default("free")
  currentPeriodEnd     DateTime? @map("current_period_end") @db.Timestamptz
  updatedAt            DateTime  @default(now()) @map("updated_at") @db.Timestamptz

  @@map("subscriptions")
}
`;

const FILES: Record<string, string> = {
  "package.json": PACKAGE_JSON,
  "tsconfig.json": TSCONFIG,
  "next.config.mjs": NEXT_CONFIG,
  ".env.example": ENV_EXAMPLE,
  ".gitignore": "node_modules\n.next\n.env\n.env*.local\n.vercel\nnext-env.d.ts\n*.tsbuildinfo\n",
  "postcss.config.mjs": `export default { plugins: { tailwindcss: {}, autoprefixer: {} } };\n`,
  "components.json": JSON.stringify(
    {
      $schema: "https://ui.shadcn.com/schema.json",
      style: "default",
      rsc: true,
      tsx: true,
      tailwind: { config: "tailwind.config.ts", css: "app/globals.css", baseColor: "zinc", cssVariables: false },
      aliases: { components: "@/components", utils: "@/lib/utils" },
    },
    null,
    2,
  ),
  "tailwind.config.ts": String.raw`import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { void: "#08090C", panel: "#0F1117", rim: "#1E1B4B", brand: "#8B5CF6" },
    },
  },
  plugins: [],
};

export default config;
`,
  "app/globals.css": String.raw`@tailwind base;
@tailwind components;
@tailwind utilities;

body {
  background: #08090c;
  color: #e4e4e7;
}
`,
  "app/layout.tsx": String.raw`import type { Metadata } from "next";
import { APP_NAME } from "@/lib/nav";
import "./globals.css";

export const metadata: Metadata = { title: APP_NAME };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
`,
  "app/page.tsx": String.raw`import { redirect } from "next/navigation";

export default function Home() {
  redirect("/dashboard");
}
`,
  "middleware.ts": String.raw`import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

type CookieToSet = { name: string; value: string; options: CookieOptions };

const PUBLIC_PREFIXES = ["/login", "/auth"];

/** Renews the Supabase session on every request and protects private pages. */
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet: CookieToSet[]) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PREFIXES.some((p) => path.startsWith(p));
  if (!user && !isPublic && !path.startsWith("/api/")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/webhooks/).*)"],
};
`,
  "lib/env.ts": String.raw`import "server-only";
import { z } from "zod";

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
});

/** Validated environment. Throws a clear message on first use when something is missing. */
export function serverEnv() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error("Variáveis de ambiente inválidas: " + parsed.error.issues.map((i) => i.path.join(".")).join(", "));
  }
  return parsed.data;
}
`,
  "lib/result.ts": String.raw`/** Return type of every Server Action: actions never throw to the client. */
export type Result<T = undefined> = { success: true; data: T } | { success: false; error: string; fieldErrors?: Record<string, string[]> };

export function ok<T>(data: T): Result<T> {
  return { success: true, data };
}

export function fail(error: string, fieldErrors?: Record<string, string[]>): Result<never> {
  return { success: false, error, fieldErrors };
}
`,
  "lib/http.ts": String.raw`import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Maps errors to safe responses; details stay in the server log under a correlation id. */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof ZodError) return NextResponse.json({ error: "Dados inválidos.", issues: err.flatten() }, { status: 400 });
  if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
  const id = crypto.randomUUID();
  console.error("[api]", id, err);
  return NextResponse.json({ error: "Erro interno.", id }, { status: 500 });
}

/** CSRF protection for mutations in Route Handlers: the Origin must match the host. */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(req.url).host) throw new HttpError(403, "Origem inválida.");
}
`,
  "lib/utils.ts": String.raw`import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** A to-one relation of a Supabase select: typed as a list without generated types, but returned as one row. */
export function one<T>(relation: T | T[] | null | undefined): T | null {
  return (Array.isArray(relation) ? relation[0] : relation) ?? null;
}

const TIME_ZONE = "America/Sao_Paulo";

export function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("pt-BR", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" });
}

/** Accepts a date column ("2026-01-31") without shifting it to the previous day. */
export function formatDate(value: string): string {
  return new Date(value.length === 10 ? value + "T12:00:00Z" : value).toLocaleDateString("pt-BR", { timeZone: TIME_ZONE });
}

export function formatMoney(value: number | string): string {
  return Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Value for an Input type="datetime-local", in the browser's time zone. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
`,
  "components/row-actions.tsx": String.raw`"use client";
import Link from "next/link";
import { useState } from "react";
import type { Result } from "@/lib/result";

/** Edit link and delete button of a table row. */
export function RowActions({ editHref, onDelete }: { editHref: string; onDelete: () => Promise<Result<unknown>> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function remove() {
    if (!window.confirm("Excluir este registro? Esta ação não pode ser desfeita.")) return;
    setPending(true);
    const result = await onDelete();
    setPending(false);
    setError(result.success ? null : result.error);
  }
  return (
    <div className="flex items-center justify-end gap-3 text-xs">
      <Link href={editHref} className="text-brand hover:underline">Editar</Link>
      <button type="button" onClick={remove} disabled={pending} className="text-red-400 hover:underline disabled:opacity-50">{pending ? "Excluindo…" : "Excluir"}</button>
      {error && <span role="alert" className="text-red-400">{error}</span>}
    </div>
  );
}
`,
  "lib/db.ts": String.raw`import "server-only";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** Prisma singleton for trusted server code only; it bypasses RLS. */
export const prisma = globalForPrisma.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
`,
  "lib/stripe.ts": String.raw`import "server-only";
import Stripe from "stripe";
import { serverEnv } from "./env";

let client: Stripe | null = null;

export function getStripe(): Stripe {
  client ??= new Stripe(serverEnv().STRIPE_SECRET_KEY);
  return client;
}
`,
  "lib/supabase/client.ts": String.raw`import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
}
`,
  "lib/supabase/server.ts": String.raw`import "server-only";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";

type CookieToSet = { name: string; value: string; options: CookieOptions };

/** Supabase client bound to the signed-in user: RLS applies to every query. */
export function createClient() {
  const store = cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet: CookieToSet[]) => {
        try {
          toSet.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Server Components cannot set cookies; the middleware renews the session.
        }
      },
    },
  });
}
`,
  "lib/supabase/admin.ts": String.raw`import "server-only";
import { createClient } from "@supabase/supabase-js";
import { serverEnv } from "../env";

/** Service-role client: bypasses RLS. Only for webhooks and trusted server routines. */
export function createAdminClient() {
  const env = serverEnv();
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}
`,
  "lib/tenant.ts": String.raw`import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";

export type MemberRole = "owner" | "admin" | "member" | "viewer";

/**
 * Identity of the current request, always taken from the validated session, never from the client.
 * Redirects to /login when there is no session.
 */
export async function requireTenant() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data, error } = await supabase.from("memberships").select("organization_id, role").eq("user_id", user.id).order("created_at").limit(1).single();
  if (error || !data) throw new Error("Usuário sem organização.");
  return { supabase, user, organizationId: data.organization_id as string, role: data.role as MemberRole };
}
`,
  "lib/billing/plans.ts": String.raw`export type PlanId = "free" | "pro";

export interface Plan {
  id: PlanId;
  name: string;
  priceCents: number;
  /** Limits per metric, per month. */
  limits: Record<string, number>;
}

export const PLANS: Plan[] = [
  { id: "free", name: "Gratuito", priceCents: 0, limits: { registros: 100 } },
  { id: "pro", name: "Pro", priceCents: 9900, limits: { registros: 10000 } },
];

export const planById = (id: string): Plan => PLANS.find((p) => p.id === id) ?? PLANS[0];
`,
  "lib/billing/quota.ts": String.raw`import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { planById } from "./plans";

/** Consumes quota atomically (RPC with row lock). Returns false when the plan limit is reached. */
export async function assertQuota(supabase: SupabaseClient, organizationId: string, metric: string, amount = 1): Promise<boolean> {
  const { data: sub } = await supabase.from("subscriptions").select("plan").eq("organization_id", organizationId).maybeSingle();
  const limit = planById(sub?.plan ?? "free").limits[metric] ?? Number.MAX_SAFE_INTEGER;
  const { error } = await supabase.rpc("consume_quota", { p_org: organizationId, p_metric: metric, p_limit: limit, p_amount: amount });
  if (!error) return true;
  if (error.message.includes("quota_exceeded")) return false;
  throw new Error(error.message);
}
`,
  "lib/store/app-store.ts": String.raw`import { create } from "zustand";

interface AppState {
  sidebarOpen: boolean;
  toggleSidebar: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  sidebarOpen: false,
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
}));
`,
  "lib/nav.ts": String.raw`export const APP_NAME = "Meu SaaS";

export const NAV_ITEMS: { href: string; label: string }[] = [
  { href: "/dashboard", label: "Painel" },
  { href: "/billing", label: "Assinatura" },
];
`,
  "app/api/billing/checkout/route.ts": String.raw`import { NextResponse } from "next/server";
import { z } from "zod";
import { planById } from "@/lib/billing/plans";
import { assertSameOrigin, errorResponse, HttpError } from "@/lib/http";
import { serverEnv } from "@/lib/env";
import { getStripe } from "@/lib/stripe";
import { requireTenant } from "@/lib/tenant";

export const runtime = "nodejs";

const bodySchema = z.object({ plan: z.enum(["pro"]) });

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { plan: planId } = bodySchema.parse(await req.json());
    const { user, organizationId, role, supabase } = await requireTenant();
    if (role !== "owner" && role !== "admin") throw new HttpError(403, "Só administradores gerenciam a assinatura.");

    const plan = planById(planId);
    const { data: sub } = await supabase.from("subscriptions").select("stripe_customer_id").eq("organization_id", organizationId).maybeSingle();
    const metadata = { organization_id: organizationId, plan: plan.id };
    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      ...(sub?.stripe_customer_id ? { customer: sub.stripe_customer_id as string } : { customer_email: user.email }),
      line_items: [{ quantity: 1, price_data: { currency: "brl", unit_amount: plan.priceCents, recurring: { interval: "month" }, product_data: { name: plan.name } } }],
      metadata,
      subscription_data: { metadata },
      success_url: serverEnv().NEXT_PUBLIC_APP_URL + "/billing?status=success",
      cancel_url: serverEnv().NEXT_PUBLIC_APP_URL + "/billing?status=cancel",
    });
    return NextResponse.json({ url: session.url });
  } catch (err) {
    return errorResponse(err);
  }
}
`,
  "app/api/billing/portal/route.ts": String.raw`import { NextResponse } from "next/server";
import { assertSameOrigin, errorResponse, HttpError } from "@/lib/http";
import { serverEnv } from "@/lib/env";
import { getStripe } from "@/lib/stripe";
import { requireTenant } from "@/lib/tenant";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { organizationId, supabase } = await requireTenant();
    const { data: sub } = await supabase.from("subscriptions").select("stripe_customer_id").eq("organization_id", organizationId).maybeSingle();
    if (!sub?.stripe_customer_id) throw new HttpError(404, "Nenhuma assinatura encontrada.");
    const portal = await getStripe().billingPortal.sessions.create({ customer: sub.stripe_customer_id as string, return_url: serverEnv().NEXT_PUBLIC_APP_URL + "/billing" });
    return NextResponse.json({ url: portal.url });
  } catch (err) {
    return errorResponse(err);
  }
}
`,
  "app/api/webhooks/stripe/route.ts": String.raw`import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { serverEnv } from "@/lib/env";
import { getStripe } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function periodEnd(sub: Stripe.Subscription): string | null {
  // On the subscription up to API 2025-02; on its items from 2025-03 on.
  const items = (sub as unknown as { items?: { data?: { current_period_end?: number }[] } }).items?.data ?? [];
  const seconds = sub.current_period_end ?? items.map((i) => i.current_period_end).find((v): v is number => typeof v === "number");
  return seconds ? new Date(seconds * 1000).toISOString() : null;
}

async function saveSubscription(sub: Stripe.Subscription, status: string) {
  const organizationId = sub.metadata.organization_id;
  if (!organizationId) return;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const { error } = await createAdminClient()
    .from("subscriptions")
    .upsert({
      organization_id: organizationId,
      stripe_customer_id: customer,
      stripe_subscription_id: sub.id,
      status,
      plan: status === "canceled" ? "free" : (sub.metadata.plan ?? "free"),
      current_period_end: periodEnd(sub),
      updated_at: new Date().toISOString(),
    });
  if (error) throw new Error(error.message);
}

async function handle(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      if (session.mode === "subscription" && session.subscription) {
        const id = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
        const sub = await getStripe().subscriptions.retrieve(id);
        await saveSubscription(sub, sub.status);
      }
      return;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
      await saveSubscription(event.data.object, event.data.object.status);
      return;
    case "customer.subscription.deleted":
      await saveSubscription(event.data.object, "canceled");
      return;
    case "invoice.payment_failed": {
      const customer = event.data.object.customer;
      const id = typeof customer === "string" ? customer : customer?.id;
      if (id) await createAdminClient().from("subscriptions").update({ status: "past_due", updated_at: new Date().toISOString() }).eq("stripe_customer_id", id);
      return;
    }
    default:
      return;
  }
}

/** Raw body for the signature check; each event id is processed once and retried if it fails. */
export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Assinatura ausente." }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(rawBody, signature, serverEnv().STRIPE_WEBHOOK_SECRET);
  } catch {
    return NextResponse.json({ error: "Assinatura inválida." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error: claim } = await admin.from("stripe_events").insert({ id: event.id, type: event.type });
  if (claim) {
    if (claim.code === "23505") return NextResponse.json({ received: true, duplicate: true });
    return NextResponse.json({ error: "Falha ao registrar o evento." }, { status: 500 });
  }
  try {
    await handle(event);
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("[stripe webhook]", event.id, err);
    await admin.from("stripe_events").delete().eq("id", event.id);
    return NextResponse.json({ error: "Falha ao processar o evento." }, { status: 500 });
  }
}
`,
  "app/auth/callback/route.ts": String.raw`import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (code) {
    const { error } = await createClient().auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL("/dashboard", url.origin));
    // Confirmation link opened in another browser: the e-mail is confirmed, the user just signs in.
    if (/code verifier/i.test(error.message)) return NextResponse.redirect(new URL("/login?confirmed=1", url.origin));
  }
  return NextResponse.redirect(new URL("/login?error=auth", url.origin));
}
`,
  "app/login/page.tsx": String.raw`import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata = { title: "Entrar" };

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
`,
  "app/login/login-form.tsx": String.raw`"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";

const schema = z.object({
  email: z.string().email("E-mail inválido."),
  password: z.string().min(8, "Mínimo de 8 caracteres."),
});
type FormValues = z.infer<typeof schema>;

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [message, setMessage] = useState<string | null>(params.get("confirmed") ? "E-mail confirmado. Entre com sua senha." : params.get("error") ? "Não foi possível concluir o login." : null);
  const form = useForm<FormValues>({ resolver: zodResolver(schema) });

  async function onSubmit(values: FormValues) {
    setMessage(null);
    const supabase = createClient();
    if (mode === "signin") {
      const { error } = await supabase.auth.signInWithPassword(values);
      if (error) {
        setMessage(/invalid login/i.test(error.message) ? "E-mail ou senha incorretos." : error.message);
        return;
      }
      router.replace("/dashboard");
      router.refresh();
      return;
    }
    const { data, error } = await supabase.auth.signUp({ ...values, options: { emailRedirectTo: window.location.origin + "/auth/callback" } });
    if (error) {
      setMessage(error.message);
      return;
    }
    if (data.session) {
      router.replace("/dashboard");
      router.refresh();
      return;
    }
    setMessage("Conta criada. Confirme pelo link enviado ao seu e-mail.");
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{mode === "signin" ? "Entrar" : "Criar conta"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="email">E-mail</Label>
            <Input id="email" type="email" autoComplete="email" aria-invalid={!!form.formState.errors.email} {...form.register("email")} />
            {form.formState.errors.email && <p className="text-xs text-red-400">{form.formState.errors.email.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Senha</Label>
            <Input id="password" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} aria-invalid={!!form.formState.errors.password} {...form.register("password")} />
            {form.formState.errors.password && <p className="text-xs text-red-400">{form.formState.errors.password.message}</p>}
          </div>
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Aguarde…" : mode === "signin" ? "Entrar" : "Criar conta"}
          </Button>
          {message && (
            <p role="status" className="rounded-md border border-rim bg-void/60 px-3 py-2 text-xs text-zinc-300">
              {message}
            </p>
          )}
          <button type="button" className="w-full text-center text-xs text-zinc-400 hover:text-zinc-200" onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>
            {mode === "signin" ? "Ainda não tem conta? Cadastre-se" : "Já tem conta? Entrar"}
          </button>
        </form>
      </CardContent>
    </Card>
  );
}
`,
  "app/(app)/layout.tsx": String.raw`import { Sidebar } from "@/components/sidebar";
import { requireTenant } from "@/lib/tenant";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireTenant();
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <Sidebar email={user.email ?? ""} />
      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
`,
  "app/(app)/error.tsx": String.raw`"use client";

import { Button } from "@/components/ui/button";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-lg font-semibold">Algo deu errado</h1>
      <p className="mt-2 text-sm text-zinc-400">Não foi possível carregar esta página. Tente novamente.</p>
      <Button className="mt-4" onClick={reset}>
        Tentar novamente
      </Button>
    </div>
  );
}
`,
  "app/(app)/loading.tsx": String.raw`export default function Loading() {
  return <div className="h-40 animate-pulse rounded-xl border border-rim bg-panel/60" aria-label="Carregando" />;
}
`,
  "app/(app)/dashboard/page.tsx": String.raw`import { requireTenant } from "@/lib/tenant";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Painel" };

export default async function DashboardPage() {
  const { user } = await requireTenant();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Painel</h1>
      <Card>
        <CardHeader>
          <CardTitle>Bem-vindo</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-zinc-400">Conectado como {user.email}.</CardContent>
      </Card>
    </div>
  );
}
`,
  "app/(app)/billing/page.tsx": String.raw`import { BillingActions } from "./billing-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { planById } from "@/lib/billing/plans";
import { requireTenant } from "@/lib/tenant";

export const metadata = { title: "Assinatura" };

export default async function BillingPage() {
  const { supabase, organizationId } = await requireTenant();
  const { data: sub } = await supabase.from("subscriptions").select("plan, status, current_period_end").eq("organization_id", organizationId).maybeSingle();
  const { data: usage } = await supabase.from("usage_counters").select("metric, used").eq("organization_id", organizationId);
  const plan = planById(sub?.plan ?? "free");
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Assinatura</h1>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Plano {plan.name} <Badge>{sub?.status ?? "inactive"}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-zinc-300">
          {sub?.current_period_end && <p>Renova em {new Date(sub.current_period_end).toLocaleDateString("pt-BR")}.</p>}
          <ul className="space-y-1">
            {Object.entries(plan.limits).map(([metric, limit]) => (
              <li key={metric}>
                {metric}: {usage?.find((u) => u.metric === metric)?.used ?? 0} de {limit}
              </li>
            ))}
          </ul>
          <BillingActions paid={plan.id !== "free"} />
        </CardContent>
      </Card>
    </div>
  );
}
`,
  "app/(app)/billing/billing-actions.tsx": String.raw`"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function BillingActions({ paid }: { paid: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) throw new Error(json.error ?? "Falha ao abrir o pagamento.");
      window.location.assign(json.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao abrir o pagamento.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {paid ? (
        <Button disabled={busy} onClick={() => void go("/api/billing/portal")}>
          Gerenciar assinatura
        </Button>
      ) : (
        <Button disabled={busy} onClick={() => void go("/api/billing/checkout", { plan: "pro" })}>
          Assinar o plano Pro
        </Button>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
`,
  "components/sidebar.tsx": String.raw`"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { APP_NAME, NAV_ITEMS } from "@/lib/nav";
import { useAppStore } from "@/lib/store/app-store";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export function Sidebar({ email }: { email: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const open = useAppStore((s) => s.sidebarOpen);
  const toggle = useAppStore((s) => s.toggleSidebar);

  async function signOut() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <aside className="border-b border-rim bg-panel md:w-60 md:border-b-0 md:border-r">
      <div className="flex items-center justify-between p-4">
        <span className="font-semibold">{APP_NAME}</span>
        <button type="button" className="md:hidden" onClick={toggle} aria-label="Abrir menu" aria-expanded={open}>
          <Menu className="h-5 w-5" />
        </button>
      </div>
      <nav className={cn("space-y-1 px-2 pb-4 md:block", open ? "block" : "hidden")} aria-label="Principal">
        {NAV_ITEMS.map((item) => (
          <Link key={item.href} href={item.href} className={cn("block rounded-md px-3 py-2 text-sm hover:bg-white/5", pathname.startsWith(item.href) && "bg-brand/20 text-white")}>
            {item.label}
          </Link>
        ))}
        <div className="mt-4 border-t border-rim px-3 pt-3 text-xs text-zinc-500">
          <p className="truncate">{email}</p>
          <button type="button" onClick={() => void signOut()} className="mt-1 hover:text-zinc-200">
            Sair
          </button>
        </div>
      </nav>
    </aside>
  );
}
`,
  "components/ui/button.tsx": String.raw`import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva("inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:pointer-events-none disabled:opacity-50", {
  variants: {
    variant: {
      default: "bg-brand text-white hover:brightness-110",
      outline: "border border-rim bg-transparent hover:bg-white/5",
      ghost: "hover:bg-white/5",
      destructive: "bg-red-600 text-white hover:bg-red-500",
    },
    size: { default: "h-10 px-4 py-2", sm: "h-8 px-3", lg: "h-11 px-6" },
  },
  defaultVariants: { variant: "default", size: "default" },
});

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} ref={ref} {...props} />;
});
Button.displayName = "Button";
`,
  "components/ui/input.tsx": String.raw`import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input ref={ref} className={cn("h-10 w-full rounded-md border border-rim bg-void px-3 text-sm placeholder:text-zinc-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50", className)} {...props} />
));
Input.displayName = "Input";
`,
  "components/ui/textarea.tsx": String.raw`import * as React from "react";
import { cn } from "@/lib/utils";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn("min-h-20 w-full rounded-md border border-rim bg-void px-3 py-2 text-sm placeholder:text-zinc-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50", className)} {...props} />
));
Textarea.displayName = "Textarea";
`,
  "components/ui/select.tsx": String.raw`import * as React from "react";
import { cn } from "@/lib/utils";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...props }, ref) => (
  <select ref={ref} className={cn("h-10 w-full rounded-md border border-rim bg-void px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50", className)} {...props} />
));
Select.displayName = "Select";
`,
  "components/ui/label.tsx": String.raw`"use client";

import * as LabelPrimitive from "@radix-ui/react-label";
import * as React from "react";
import { cn } from "@/lib/utils";

export const Label = React.forwardRef<React.ElementRef<typeof LabelPrimitive.Root>, React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root>>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root ref={ref} className={cn("text-xs font-medium text-zinc-300", className)} {...props} />
));
Label.displayName = "Label";
`,
  "components/ui/badge.tsx": String.raw`import { cn } from "@/lib/utils";

export function Badge({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) {
  return <span className={cn("inline-flex items-center rounded-full border border-rim bg-white/5 px-2 py-0.5 text-xs font-medium", className)} {...props} />;
}
`,
  "components/ui/card.tsx": String.raw`import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-xl border border-rim bg-panel", className)} {...props} />;
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-5 pb-2", className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("text-base font-semibold", className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-5 pt-2", className)} {...props} />;
}
`,
  "components/ui/table.tsx": String.raw`import { cn } from "@/lib/utils";

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="overflow-x-auto rounded-xl border border-rim">
      <table className={cn("w-full text-left text-sm", className)} {...props} />
    </div>
  );
}

export function Th({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn("bg-white/5 px-3 py-2 font-medium text-zinc-300", className)} {...props} />;
}

export function Td({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("border-t border-rim px-3 py-2 align-top", className)} {...props} />;
}
`,
  "prisma/schema.prisma": PRISMA_SCHEMA,
  "supabase/migrations/0001_base.sql": BASE_MIGRATION,
  "README.md": String.raw`# Meu SaaS

Gerado com o Aetheron OS: Next.js (App Router), Supabase com RLS, Stripe, Tailwind e shadcn/ui.

## Como rodar

1. Copie .env.example para .env.local e preencha as chaves.
2. No SQL Editor do Supabase, rode os arquivos de supabase/migrations em ordem.
3. npm install
4. npm run dev

## Stripe

Crie um webhook apontando para /api/webhooks/stripe com os eventos checkout.session.completed,
customer.subscription.created, customer.subscription.updated, customer.subscription.deleted e
invoice.payment_failed. Copie o Signing secret para STRIPE_WEBHOOK_SECRET.

## Arquitetura

- lib/tenant.ts: identidade do usuário e da organização, sempre vinda da sessão.
- supabase/migrations: tabelas com RLS por organização.
- app/(app): telas privadas; cada funcionalidade tem page.tsx, um formulário cliente e actions.ts.
- lib/billing: planos e cotas (RPC com trava de linha).
`,
};

export const SAAS_KIT_FILES: KitFile[] = Object.entries(FILES).map(([path, content]) => ({ path, content }));
export const SAAS_KIT_PATHS: ReadonlySet<string> = new Set(Object.keys(FILES));

/** Rebuilds the sidebar from the pages that exist, so every screen is reachable. */
export function navFile(files: KitFile[], appName?: string): KitFile {
  const current = files.find((f) => f.path === "lib/nav.ts")?.content ?? "";
  const name = appName ?? /APP_NAME = ("(?:[^"\\]|\\.)*")/.exec(current)?.[1];
  const items = files
    .map((f) => ({ slug: /^app\/\(app\)\/([^/]+)\/page\.tsx$/.exec(f.path)?.[1], content: f.content }))
    .filter((f): f is { slug: string; content: string } => !!f.slug && f.slug !== "dashboard" && f.slug !== "billing")
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map(({ slug, content }) => ({
      href: `/${slug}`,
      label: /metadata\s*=\s*\{\s*title:\s*["'`]([^"'`]+)["'`]/.exec(content)?.[1] ?? slug.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase()),
    }));
  const all = [{ href: "/dashboard", label: "Painel" }, ...items, { href: "/billing", label: "Assinatura" }];
  const nameLiteral = appName ? JSON.stringify(appName) : (name ?? '"Meu SaaS"');
  return { path: "lib/nav.ts", content: `export const APP_NAME = ${nameLiteral};\n\nexport const NAV_ITEMS: { href: string; label: string }[] = ${JSON.stringify(all, null, 2)};\n` };
}

/** Project-relative import targets that do not exist (wrong depth, invented modules). */
export function brokenImports(files: KitFile[]): string[] {
  const paths = new Set(files.map((f) => f.path));
  const exists = (base: string) => [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].some((c) => paths.has(c));
  const broken: string[] = [];
  for (const file of files) {
    if (!/\.(ts|tsx)$/.test(file.path)) continue;
    for (const match of file.content.matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)["']((?:@\/|\.\.?\/)[^"']+)["']/gm)) {
      const spec = match[1];
      let target: string;
      if (spec.startsWith("@/")) {
        target = spec.slice(2);
      } else {
        const parts = file.path.split("/").slice(0, -1);
        for (const seg of spec.split("/")) {
          if (seg === "..") parts.pop();
          else if (seg !== ".") parts.push(seg);
        }
        target = parts.join("/");
      }
      if (/\.(css|json)$/.test(target) ? !paths.has(target) : !exists(target)) broken.push(`${file.path} importa "${spec}"`);
    }
  }
  return broken;
}

/** What the model must know about the kit. Shown in the system prompt for new builds. */
export const SAAS_KIT_GUIDE = String.raw`## Kit base (já está no projeto: NÃO reescreva estes arquivos)
O servidor já criou a infraestrutura testada. Você escreve apenas o domínio do cliente.
Já existem: package.json, tsconfig.json, next.config.mjs (cabeçalhos de segurança), tailwind, middleware.ts, login e cadastro (app/login), app/layout.tsx, app/(app)/layout.tsx com navegação (a lista de telas é gerada sozinha a partir das páginas), error.tsx, loading.tsx, app/(app)/dashboard/page.tsx, assinatura (app/(app)/billing, checkout, portal e webhook Stripe idempotente), prisma/schema.prisma, supabase/migrations/0001_base.sql (organizations, memberships, is_member, has_role, set_updated_at, subscriptions, usage_counters, stripe_events, consume_quota com FOR UPDATE).

APIs do kit, sempre com o alias "@/":
- requireTenant() de "@/lib/tenant": retorna { supabase, user, organizationId, role } a partir da sessão (redireciona para /login sem sessão). Use nas páginas e em toda Server Action; nunca aceite organization_id vindo do cliente.
- Result, ok(data), fail(mensagem, fieldErrors) de "@/lib/result".
- assertQuota(supabase, organizationId, "registros") de "@/lib/billing/quota": devolve false quando a cota acaba. Use ao criar registros principais.
- De "@/lib/utils": cn; one(relação) para ler relações; formatDate, formatDateTime e formatMoney para exibir; toLocalInput(iso) para preencher Input type="datetime-local" ao editar.
- RowActions de "@/components/row-actions": editar e excluir de cada linha da tabela.
- Componentes: Button de "@/components/ui/button"; Input, Textarea, Select, Label de "@/components/ui/<nome>"; Card, CardHeader, CardTitle, CardContent de "@/components/ui/card"; Badge de "@/components/ui/badge"; Table, Th, Td de "@/components/ui/table". Não há outros: não importe componentes inexistentes nem bibliotecas fora do package.json.

## O que você escreve, nesta ordem
1. set_blueprint: nome curto do sistema no idioma do cliente (aparece no menu), entidades, telas do domínio (sem login, cadastro de usuário, painel ou assinatura, que já existem) e papéis.
2. supabase/migrations/0002_dominio.sql: tabelas do domínio, cada uma com organization_id, RLS e quatro políticas (select, insert, update, delete). Crie cada tabela depois das tabelas que ela referencia.
3. lib/validation/<entidade>.ts: schemas Zod e tipos inferidos.
4. Para cada tela, em app/(app)/<tela>/ (pasta em minúsculas com hífen, como ordens-de-servico): actions.ts com salvar e excluir, formulário cliente <tela>-form.tsx para criar e editar, e page.tsx (Server Component com a listagem). Toda tela tem criar, listar, editar e excluir. O title do metadata é o nome da tela no menu, com acentos.
5. app/(app)/dashboard/page.tsx: troque pelo painel do negócio, com um Card por indicador e contagens reais do banco. Contagem: const { count } = await supabase.from("clientes").select("id", { count: "exact", head: true }).eq("organization_id", organizationId);
6. preview.html.

## Exemplo completo de uma funcionalidade (siga exatamente este padrão)
-- supabase/migrations/0002_dominio.sql
create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index clientes_org_idx on public.clientes (organization_id);
create trigger clientes_updated_at before update on public.clientes for each row execute function public.set_updated_at();
alter table public.clientes enable row level security;
create policy clientes_select on public.clientes for select using (public.is_member(organization_id));
create policy clientes_insert on public.clientes for insert with check (public.is_member(organization_id));
create policy clientes_update on public.clientes for update using (public.is_member(organization_id));
create policy clientes_delete on public.clientes for delete using (public.has_role(organization_id, array['owner', 'admin']::public.member_role[]));

// lib/validation/clientes.ts
import { z } from "zod";
export const clienteSchema = z.object({ nome: z.string().trim().min(1, "Informe o nome.").max(120) });
export type ClienteInput = z.infer<typeof clienteSchema>;

// app/(app)/clientes/actions.ts
"use server";
import { revalidatePath } from "next/cache";
import { assertQuota } from "@/lib/billing/quota";
import { fail, ok, type Result } from "@/lib/result";
import { requireTenant } from "@/lib/tenant";
import { clienteSchema, type ClienteInput } from "@/lib/validation/clientes";

export async function salvarCliente(input: ClienteInput, id?: string): Promise<Result<{ id: string }>> {
  const parsed = clienteSchema.safeParse(input);
  if (!parsed.success) return fail("Confira os campos.", parsed.error.flatten().fieldErrors);
  try {
    const { supabase, organizationId } = await requireTenant();
    if (id) {
      const { error } = await supabase.from("clientes").update(parsed.data).eq("id", id).eq("organization_id", organizationId);
      if (error) return fail("Não foi possível salvar.");
      revalidatePath("/clientes");
      return ok({ id });
    }
    if (!(await assertQuota(supabase, organizationId, "registros"))) return fail("Limite do plano atingido. Faça upgrade em Assinatura.");
    const { data, error } = await supabase.from("clientes").insert({ ...parsed.data, organization_id: organizationId }).select("id").single();
    if (error) return fail("Não foi possível salvar.");
    revalidatePath("/clientes");
    return ok({ id: data.id as string });
  } catch (err) {
    if (err instanceof Error && err.message === "NEXT_REDIRECT") throw err;
    return fail("Erro inesperado. Tente novamente.");
  }
}

export async function excluirCliente(id: string): Promise<Result<{ id: string }>> {
  try {
    const { supabase, organizationId } = await requireTenant();
    const { error } = await supabase.from("clientes").delete().eq("id", id).eq("organization_id", organizationId);
    if (error) return fail(error.code === "23503" ? "Há registros ligados a este item. Exclua-os primeiro." : "Não foi possível excluir.");
    revalidatePath("/clientes");
    return ok({ id });
  } catch (err) {
    if (err instanceof Error && err.message === "NEXT_REDIRECT") throw err;
    return fail("Erro inesperado. Tente novamente.");
  }
}

// app/(app)/clientes/clientes-form.tsx
"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clienteSchema, type ClienteInput } from "@/lib/validation/clientes";
import { salvarCliente } from "./actions";

export function ClientesForm({ registro }: { registro?: ClienteInput & { id: string } }) {
  const router = useRouter();
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const form = useForm<ClienteInput>({ resolver: zodResolver(clienteSchema), defaultValues: { nome: registro?.nome ?? "" } });
  async function onSubmit(values: ClienteInput) {
    const result = await salvarCliente(values, registro?.id);
    setStatus(result.success ? { ok: true, text: "Cliente salvo." } : { ok: false, text: result.error });
    if (!result.success) return;
    if (registro) router.push("/clientes");
    else form.reset();
  }
  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="nome">Nome</Label>
        <Input id="nome" aria-invalid={!!form.formState.errors.nome} {...form.register("nome")} />
        {form.formState.errors.nome && <p className="text-xs text-red-400">{form.formState.errors.nome.message}</p>}
      </div>
      <Button type="submit" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Salvando…" : "Salvar"}</Button>
      {status && <p role="status" className={status.ok ? "text-xs text-emerald-400" : "text-xs text-red-400"}>{status.text}</p>}
    </form>
  );
}

// app/(app)/clientes/page.tsx
import { RowActions } from "@/components/row-actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import { requireTenant } from "@/lib/tenant";
import { excluirCliente } from "./actions";
import { ClientesForm } from "./clientes-form";

export const metadata = { title: "Clientes" };

export default async function ClientesPage({ searchParams }: { searchParams: { editar?: string } }) {
  const { supabase, organizationId } = await requireTenant();
  const { data: clientes } = await supabase.from("clientes").select("id, nome").eq("organization_id", organizationId).order("created_at", { ascending: false });
  const registro = clientes?.find((c) => c.id === searchParams.editar);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Clientes</h1>
      <Card>
        <CardHeader><CardTitle>{registro ? "Editar cliente" : "Novo cliente"}</CardTitle></CardHeader>
        <CardContent><ClientesForm key={registro?.id ?? "novo"} registro={registro} /></CardContent>
      </Card>
      {clientes && clientes.length > 0 ? (
        <Table>
          <thead><tr><Th>Nome</Th><Th /></tr></thead>
          <tbody>{clientes.map((c) => <tr key={c.id}><Td>{c.nome}</Td><Td><RowActions editHref={"/clientes?editar=" + c.id} onDelete={excluirCliente.bind(null, c.id)} /></Td></tr>)}</tbody>
        </Table>
      ) : (
        <p className="text-sm text-zinc-500">Nenhum cliente cadastrado ainda.</p>
      )}
    </div>
  );
}

## Regras de tipos e formulários (o projeto usa Zod 3; quebrar estas regras quebra o build ou a tela)
- Lista de opções: z.enum(["a", "b"], { message: "Escolha uma opção." }). Nunca passe uma string como segundo argumento.
- Data vinda de formulário é texto: z.string().min(1, "Informe a data."), com Input type="date" ou type="datetime-local". Nunca use z.date, z.coerce.date nem valueAsDate.
- Número: z.number({ invalid_type_error: "Informe um valor." }).positive("Informe um valor maior que zero."), com form.register("valor", { valueAsNumber: true }).
- Campo opcional de texto chega como "" do navegador: z.string().trim().max(120), ou z.union([z.string().email("E-mail inválido."), z.literal("")]) quando há formato. Na coluna, deixe null permitido e, na Server Action, grave valor || null. Nunca use .optional() nem .nullable() em campo de formulário.
- Não use .default, .transform, .preprocess nem z.coerce em schema de formulário: valores iniciais ficam em defaultValues do useForm.
- defaultValues sempre com todos os campos: registro?.campo ?? "" para texto, data e relação; registro?.status ?? um valor válido para enum; registro?.valor para número.
- O tipo do useForm é z.infer do schema.
- revalidatePath recebe só o caminho da tela, sem query: revalidatePath("/encomendas"). A tela aberta em ?editar= é atualizada junto.

## Relações entre tabelas (o usuário escolhe por nome; ele nunca digita nem vê um id)
- Coluna <entidade>_id é sempre um Select com as opções vindas do banco. Nunca use Input para ela.
- Toda tabela referenciada precisa da própria tela de cadastro, para que o Select tenha opções. Pessoas do negócio (profissional, vendedor, motorista, professor) são uma tabela do domínio com nome e tela própria; nunca referencie memberships nem auth.users para isso.
- A listagem mostra o nome do registro relacionado, nunca o id. Sem opções cadastradas, a tela mostra um link para o cadastro em vez do formulário.
- Leia relação sempre com one(): one(a.clientes)?.nome; relação dentro de relação: one(one(m.matriculas)?.alunos)?.nome. Nunca escreva a.clientes?.nome: isso não compila.
- O Select recebe sempre uma lista { id, nome }. Quando o nome vem de uma relação, converta antes de passar: agendamentos.map((a) => ({ id: a.id, nome: one(a.clientes)?.nome ?? "" })). Quando a coluna tem outro nome (modelo, placa, descricao), converta do mesmo jeito: veiculos?.map((v) => ({ id: v.id, nome: v.modelo })). O select do Supabase não aceita "as".
- Itens de um registro (peças de uma ordem, itens de um pedido): o formulário e a lista dos itens ficam na mesma page.tsx do registro, visíveis quando ele está aberto em ?editar=. Tudo que você escreve precisa ser alcançável por uma tela: formulário escrito é formulário usado.
- Exemplo completo, sobre a tabela clientes acima:

-- supabase/migrations/0002_dominio.sql
create table public.agendamentos (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  cliente_id uuid not null references public.clientes (id) on delete restrict,
  inicio timestamptz not null,
  status text not null default 'agendado' check (status in ('agendado', 'concluido', 'cancelado')),
  valor numeric(12, 2) not null check (valor > 0),
  observacoes text check (char_length(observacoes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

// lib/validation/agendamentos.ts
import { z } from "zod";
export const AGENDAMENTO_STATUS = ["agendado", "concluido", "cancelado"] as const;
export const agendamentoSchema = z.object({
  cliente_id: z.string().uuid("Selecione o cliente."),
  inicio: z.string().min(1, "Informe a data e a hora."),
  status: z.enum(AGENDAMENTO_STATUS, { message: "Escolha o status." }),
  valor: z.number({ invalid_type_error: "Informe o valor." }).positive("Informe um valor maior que zero."),
  observacoes: z.string().trim().max(500),
});
export type AgendamentoInput = z.infer<typeof agendamentoSchema>;

// app/(app)/agendamentos/actions.ts: igual a clientes; o insert e o update gravam observacoes vazio como null
const dados = { ...parsed.data, observacoes: parsed.data.observacoes || null };

// app/(app)/agendamentos/agendamentos-form.tsx
"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { toLocalInput } from "@/lib/utils";
import { agendamentoSchema, AGENDAMENTO_STATUS, type AgendamentoInput } from "@/lib/validation/agendamentos";
import { salvarAgendamento } from "./actions";

export function AgendamentosForm({ clientes, registro }: { clientes: { id: string; nome: string }[]; registro?: AgendamentoInput & { id: string } }) {
  const router = useRouter();
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const form = useForm<AgendamentoInput>({
    resolver: zodResolver(agendamentoSchema),
    defaultValues: { cliente_id: registro?.cliente_id ?? "", inicio: registro ? toLocalInput(registro.inicio) : "", status: registro?.status ?? "agendado", valor: registro?.valor, observacoes: registro?.observacoes ?? "" },
  });
  async function onSubmit(values: AgendamentoInput) {
    // The browser knows the customer's time zone; the server does not.
    const result = await salvarAgendamento({ ...values, inicio: new Date(values.inicio).toISOString() }, registro?.id);
    setStatus(result.success ? { ok: true, text: "Agendamento salvo." } : { ok: false, text: result.error });
    if (!result.success) return;
    if (registro) router.push("/agendamentos");
    else form.reset();
  }
  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="cliente_id">Cliente</Label>
        <Select id="cliente_id" aria-invalid={!!form.formState.errors.cliente_id} {...form.register("cliente_id")}>
          <option value="">Selecione…</option>
          {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </Select>
        {form.formState.errors.cliente_id && <p className="text-xs text-red-400">{form.formState.errors.cliente_id.message}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="inicio">Data e hora</Label>
        <Input id="inicio" type="datetime-local" aria-invalid={!!form.formState.errors.inicio} {...form.register("inicio")} />
        {form.formState.errors.inicio && <p className="text-xs text-red-400">{form.formState.errors.inicio.message}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="status">Status</Label>
        <Select id="status" {...form.register("status")}>
          {AGENDAMENTO_STATUS.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="valor">Valor (R$)</Label>
        <Input id="valor" type="number" step="0.01" aria-invalid={!!form.formState.errors.valor} {...form.register("valor", { valueAsNumber: true })} />
        {form.formState.errors.valor && <p className="text-xs text-red-400">{form.formState.errors.valor.message}</p>}
      </div>
      <Button type="submit" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Salvando…" : "Salvar"}</Button>
      {status && <p role="status" className={status.ok ? "text-xs text-emerald-400" : "text-xs text-red-400"}>{status.text}</p>}
    </form>
  );
}

// app/(app)/agendamentos/page.tsx (mesma estrutura de clientes; o que muda é isto)
import Link from "next/link";
import { formatDateTime, formatMoney, one } from "@/lib/utils";
const [{ data: agendamentos }, { data: clientes }] = await Promise.all([
  supabase.from("agendamentos").select("id, cliente_id, inicio, status, valor, observacoes, clientes(nome)").eq("organization_id", organizationId).order("inicio", { ascending: true }),
  supabase.from("clientes").select("id, nome").eq("organization_id", organizationId).order("nome"),
]);
<CardContent>{clientes && clientes.length > 0 ? <AgendamentosForm key={registro?.id ?? "novo"} clientes={clientes} registro={registro} /> : <Link href="/clientes" className="text-sm text-brand underline">Cadastre um cliente primeiro</Link>}</CardContent>
<Td>{one(a.clientes)?.nome}</Td>
<Td>{formatDateTime(a.inicio)}</Td>
<Td>{formatMoney(a.valor)}</Td>

## Regra de negócio que altera saldo (estoque, vagas, saldo de conta)
O saldo muda somente em gatilhos do banco, na mesma transação do registro que o consome. Assim, salvar o item e baixar o saldo nunca se separam, e excluir, editar ou cancelar devolvem o saldo sozinhos. A Server Action só grava o item: não altere o saldo nela e não crie RPC de baixa. Exemplo completo:

-- supabase/migrations/0002_dominio.sql
create table public.produtos (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 120),
  estoque integer not null check (estoque >= 0)
);
alter table public.produtos enable row level security;
create policy produtos_select on public.produtos for select using (public.is_member(organization_id));
create policy produtos_update on public.produtos for update using (public.is_member(organization_id));
create table public.encomendas (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  status text not null default 'pendente' check (status in ('pendente', 'entregue', 'cancelada'))
);
alter table public.encomendas enable row level security;
create table public.encomenda_itens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  encomenda_id uuid not null references public.encomendas (id) on delete cascade,
  produto_id uuid not null references public.produtos (id) on delete restrict,
  quantidade integer not null check (quantidade > 0),
  estoque_baixado boolean not null default true
);
alter table public.encomenda_itens enable row level security;

create function public.encomenda_itens_estoque() returns trigger language plpgsql set search_path = public as $$
declare v_saldo integer;
begin
  if tg_op in ('UPDATE', 'DELETE') and old.estoque_baixado then
    update public.produtos set estoque = estoque + old.quantidade where id = old.produto_id;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.estoque_baixado then
    select estoque into v_saldo from public.produtos where id = new.produto_id for update;
    if v_saldo is null or v_saldo < new.quantidade then raise exception 'estoque_insuficiente'; end if;
    update public.produtos set estoque = estoque - new.quantidade where id = new.produto_id;
  end if;
  return new;
end $$;
create trigger encomenda_itens_estoque after insert or update or delete on public.encomenda_itens for each row execute function public.encomenda_itens_estoque();

create function public.encomendas_cancelamento() returns trigger language plpgsql set search_path = public as $$
begin
  update public.encomenda_itens set estoque_baixado = (new.status <> 'cancelada') where encomenda_id = new.id and estoque_baixado is distinct from (new.status <> 'cancelada');
  return new;
end $$;
create trigger encomendas_cancelamento after update of status on public.encomendas for each row execute function public.encomendas_cancelamento();

Regras do padrão:
- A coluna estoque_baixado não entra em schema Zod nem em formulário.
- Os gatilhos não usam security definer: o RLS continua valendo, e um produto de outra empresa cai em estoque_insuficiente.
- Sem status de cancelamento, omita o segundo gatilho.
- Quando produto, quantidade e status ficam na mesma tabela (venda simples), use um único gatilho after como o acima e mais um before insert or update que faça new.estoque_baixado := new.status <> 'cancelada'; return new;
- Na Server Action, tanto no insert e no update do item quanto no update do status do registro pai, traduza o erro: if (error) return fail(error.message.includes("estoque_insuficiente") ? "Estoque insuficiente." : "Não foi possível salvar.");
- O formulário de itens só aparece quando o registro não está cancelado: registro && registro.status !== "cancelada".
- A lista dos itens fica na mesma tela, com o registro aberto: nome, quantidade e excluir. <RowActions editHref={"/encomendas?editar=" + registro.id} onDelete={excluirEncomendaItem.bind(null, item.id)} />. Importar uma função sem usá-la não conta: o cliente precisa conseguir ver e excluir cada item.
`;
