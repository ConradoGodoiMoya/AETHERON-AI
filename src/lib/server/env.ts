import "server-only";

// Validador seguro de variáveis de ambiente do servidor.
// Em produção, variáveis obrigatórias ausentes derrubam a inicialização; em
// desenvolvimento apenas avisam, para manter os modos local e simulação.
function getEnvVar(key: string, optional: boolean = false): string {
  const value = process.env[key];
  if (!value && !optional) {
    const message = `[AETHERON ERROR] Variável de ambiente obrigatória ausente: ${key}`;
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
      throw new Error(message);
    }
    console.warn(message);
  }
  return value || "";
}

export const env = {
  // Supabase
  supabaseUrl: getEnvVar("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: getEnvVar("NEXT_PUBLIC_SUPABASE_ANON_KEY"),

  // IA (Servidor) — provedor único: OpenAI
  openaiApiKey: getEnvVar("OPENAI_API_KEY"),

  // Supabase Admin (Servidor) — única credencial autorizada a alterar créditos
  supabaseServiceRoleKey: getEnvVar("SUPABASE_SERVICE_ROLE_KEY", true),
  // Segredo HMAC do webhook de pagamento (recargas Pix/Cartão)
  creditsWebhookSecret: getEnvVar("CREDITS_WEBHOOK_SECRET", true),

  // Stripe (Servidor) — checkout e webhook de pagamentos
  stripeSecretKey: getEnvVar("STRIPE_SECRET_KEY", true),
  stripeWebhookSecret: getEnvVar("STRIPE_WEBHOOK_SECRET", true),

  // Vercel (Opcional)
  vercelToken: getEnvVar("VERCEL_TOKEN", true),
  vercelTeamId: getEnvVar("VERCEL_TEAM_ID", true),

  ragMaxMb: Number(process.env.RAG_MAX_FILE_MB ?? 10) || 10,

  // Roteamento de modelos (opcional): substitui os modelos de cada nível.
  modelRealtime: getEnvVar("AETHERON_MODEL_REALTIME", true) || "gpt-4o-mini",
  modelStandard: getEnvVar("AETHERON_MODEL_STANDARD", true) || "gpt-4o",
  modelDeep: getEnvVar("AETHERON_MODEL_DEEP", true) || "gpt-4o",
};

/** Shape consumed by the server modules (clients, routes, deploy). */
export const serverEnv = {
  openaiKey: env.openaiApiKey,
  supabaseUrl: env.supabaseUrl,
  supabaseServiceRoleKey: env.supabaseServiceRoleKey,
  creditsWebhookSecret: env.creditsWebhookSecret,
  stripeSecretKey: env.stripeSecretKey,
  stripeWebhookSecret: env.stripeWebhookSecret,
  vercelToken: env.vercelToken,
  vercelTeamId: env.vercelTeamId,
  ragMaxMb: env.ragMaxMb,
  models: {
    realtime: env.modelRealtime,
    standard: env.modelStandard,
    deep: env.modelDeep,
  },
};

export const hasOpenAI = () => serverEnv.openaiKey.length > 0;
export const hasVercel = () => serverEnv.vercelToken.length > 0;
