import "server-only";
import OpenAI from "openai";

/** The account has no balance left: unlike a rate limit, waiting does not help. */
export function isQuotaExhausted(err: unknown): boolean {
  const { code, type, message } = (err ?? {}) as { code?: unknown; type?: unknown; message?: unknown };
  return code === "insufficient_quota" || code === "credit_balance_exhausted" || type === "insufficient_quota" || /exceeded your current quota|no credits remaining/i.test(String(message ?? ""));
}

/**
 * Turns infrastructure errors into branded, actionable Portuguese messages. The raw error
 * (with provider details) is logged on the server only; the browser never sees vendor names.
 */
export function friendlyLlmError(err: unknown): string {
  if (err instanceof OpenAI.APIError) {
    const code = typeof err.code === "string" ? err.code : "";
    if (isQuotaExhausted(err)) {
      return "A Engine Aetheron Core está temporariamente indisponível (capacidade do servidor esgotada). Tente novamente mais tarde.";
    }
    if (err instanceof OpenAI.AuthenticationError || err instanceof OpenAI.PermissionDeniedError) {
      return "A Engine Aetheron Core está indisponível por configuração do servidor. O administrador foi notificado nos registros.";
    }
    if (err instanceof OpenAI.NotFoundError || code === "model_not_found") return "Engine selecionada indisponível. Escolha outra engine na configuração.";
    if (err instanceof OpenAI.RateLimitError) return "Aetheron Neural Mesh com alta demanda. Aguarde alguns segundos e tente novamente.";
    if (code === "context_length_exceeded") return "O pedido ficou grande demais para a Engine Aetheron Core. Reduza o histórico ou divida a tarefa.";
    if (err instanceof OpenAI.APIConnectionError) return "Falha de conexão com a Aetheron Neural Mesh. Tente novamente.";
    if (err instanceof OpenAI.BadRequestError) return "A Engine Aetheron Core não conseguiu processar este pedido. Reformule e tente novamente.";
    if (typeof err.status === "number" && err.status >= 500) return "Instabilidade temporária na Aetheron Neural Mesh. Tente novamente.";
  }
  if (err instanceof Error && /terminated|body timeout|socket hang up/i.test(err.message)) {
    return "A conexão com a Engine Aetheron Core caiu durante a geração. Os arquivos concluídos foram mantidos — peça para continuar.";
  }
  return "Erro interno do Aetheron OS AI. Tente novamente.";
}
