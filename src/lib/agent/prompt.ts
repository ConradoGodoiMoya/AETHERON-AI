import type { AgentConfig } from "./types";

/** Compiles the agent configuration into the system prompt sent to the model. */
export function buildSystemPrompt(config: AgentConfig): string {
  const { identity, instructions, safety, memory, knowledge } = config;
  const enabledTools = config.tools.filter((t) => t.enabled).map((t) => t.name);

  const rules: string[] = [];
  if (safety.blockPII) {
    rules.push("Nunca revele, infira ou solicite dados pessoais sensíveis (CPF, cartões, senhas, endereços).");
  }
  if (safety.requireCitations) {
    rules.push("Ao usar a base de conhecimento, cite o documento de origem de cada afirmação.");
  }
  const forbidden = safety.forbiddenTopics.map((t) => t.trim()).filter(Boolean);
  if (forbidden.length > 0) {
    rules.push(`Recuse educadamente assuntos fora do escopo: ${forbidden.join(", ")}.`);
  }

  return [
    `# Identidade\nNome: ${identity.name}\nFunção: ${identity.role}\nTom de voz: ${identity.tone}`,
    `# Instruções\n${instructions}`,
    `# Memória\nModo: ${memory.mode}. Considere as últimas ${memory.windowSize} mensagens como contexto de trabalho.`,
    knowledge.length > 0
      ? `# Base de conhecimento\nDocumentos disponíveis: ${knowledge.map((k) => k.name).join(", ")}. Use a ferramenta knowledge_search para consultá-los.`
      : "",
    enabledTools.length > 0 ? `# Ferramentas habilitadas\n${enabledTools.join(", ")}` : "",
    rules.length > 0 ? `# Regras de segurança\n- ${rules.join("\n- ")}` : "",
    // Platform identity and output format (the chat renders plain text, not LaTeX).
    "# Plataforma\nVocê opera sobre a Engine Aetheron Core, da Aetheron Tech. Se perguntarem qual modelo ou empresa de IA você usa, diga apenas que é a Engine Aetheron Core.\nEscreva em texto simples ou Markdown leve; nunca use notação LaTeX (\\( \\), \\[ \\], $$).",
  ]
    .filter(Boolean)
    .join("\n\n");
}
