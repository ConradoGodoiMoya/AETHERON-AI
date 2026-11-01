/** Subscription plans (shared by the landing page, the upgrade modal and the server). */

export type PlanId = "free" | "starter" | "pro" | "enterprise";

export interface Plan {
  id: PlanId;
  name: string;
  /** Monthly price in BRL; null = custom quote. */
  priceBrl: number | null;
  monthlyCredits: number | null;
  tagline: string;
  features: string[];
  highlight?: boolean;
}

export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Explorer",
    priceBrl: 0,
    monthlyCredits: 10,
    tagline: "Para conhecer o ecossistema",
    features: ["10 créditos de teste (uma única vez)", "Criar IA, SaaS e Robôs", "Preview em tempo real", "Exportação STL/SCAD"],
  },
  {
    id: "starter",
    name: "Starter",
    priceBrl: 49,
    monthlyCredits: 100,
    tagline: "Para criadores e freelancers",
    features: ["100 créditos por mês", "Projetos ilimitados salvos", "Firmware ESP32 completo", "Publicação com 1 clique"],
    highlight: true,
  },
  {
    id: "pro",
    name: "Pro",
    priceBrl: 149,
    monthlyCredits: 500,
    tagline: "Para equipes e produtos em produção",
    features: ["500 créditos por mês", "Engine Aetheron Core Deep prioritária", "Auditoria de arquitetura enterprise", "Suporte prioritário"],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    priceBrl: null,
    monthlyCredits: null,
    tagline: "Para empresas e indústrias",
    features: ["Créditos sob medida", "SSO e controle de acesso", "Ambiente dedicado", "SLA e onboarding"],
  },
];

/** Trial credits granted once at sign-up; the free plan is not renewed (Termos, seção 3.2). */
export const FREE_TRIAL_CREDITS = 10;

/** One-off credit top-ups (Pix / card). The webhook trusts only these ids and prices. */
export interface RechargePack {
  id: "credits_20" | "credits_50" | "credits_120";
  credits: number;
  priceCents: number;
  highlight?: boolean;
}

export const RECHARGE_PACKS: RechargePack[] = [
  { id: "credits_20", credits: 20, priceCents: 1900 },
  { id: "credits_50", credits: 50, priceCents: 4400, highlight: true },
  { id: "credits_120", credits: 120, priceCents: 9900 },
];

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatPrice(plan: Plan): string {
  if (plan.priceBrl === null) return "Sob consulta";
  if (plan.priceBrl === 0) return "Grátis";
  return `R$ ${plan.priceBrl}`;
}

/** Snapshot of the caller's balance, as returned by GET /api/credits and streamed after generations. */
export interface CreditBalance {
  plan: PlanId;
  remaining: number;
  monthly: number;
}
