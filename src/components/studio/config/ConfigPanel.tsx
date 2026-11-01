"use client";

import { useEffect, useState } from "react";
import { Brain, Database, Fingerprint, ScrollText, ShieldCheck, SlidersHorizontal, Wrench } from "lucide-react";
import { Panel } from "@/components/ui/Panel";
import { Toggle } from "@/components/ui/Toggle";
import { MODEL_OPTIONS } from "@/lib/agent/defaults";
import type { MemoryMode } from "@/lib/agent/types";
import { useStudio } from "@/lib/store/studio";
import { ConfigModule } from "./ConfigModule";
import { KnowledgeUploader } from "./KnowledgeUploader";

const MEMORY_MODES: { id: MemoryMode; label: string }[] = [
  { id: "none", label: "Sem memória" },
  { id: "buffer", label: "Janela deslizante" },
  { id: "summary", label: "Resumo progressivo" },
  { id: "vector", label: "Vetorial (longo prazo)" },
];

export function ConfigPanel() {
  const config = useStudio((s) => s.config);
  const updateConfig = useStudio((s) => s.updateConfig);
  const recentlyPatched = useStudio((s) => s.recentlyPatched);
  const [flash, setFlash] = useState<string[]>([]);

  // Briefly highlight the modules the co-pilot just changed.
  useEffect(() => {
    if (recentlyPatched.length === 0) return;
    setFlash(recentlyPatched);
    const t = setTimeout(() => setFlash([]), 2200);
    return () => clearTimeout(t);
  }, [recentlyPatched]);

  const { identity, memory, safety } = config;
  const enabledTools = config.tools.filter((t) => t.enabled).length;

  return (
    <Panel title="Configuração do Agente" icon={SlidersHorizontal} className="lg:h-full">
      <div className="scroll-thin flex-1 space-y-2.5 overflow-y-auto p-3">
        <ConfigModule title="Identidade" icon={Fingerprint} defaultOpen highlight={flash.includes("identity")}>
          <div>
            <label className="label" htmlFor="agent-name">Nome</label>
            <input
              id="agent-name"
              className="field"
              value={identity.name}
              maxLength={80}
              onChange={(e) => updateConfig("identity", { ...identity, name: e.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="agent-description">Descrição</label>
            <input
              id="agent-description"
              className="field"
              value={identity.description}
              maxLength={500}
              onChange={(e) => updateConfig("identity", { ...identity, description: e.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="agent-role">Função</label>
            <input
              id="agent-role"
              className="field"
              value={identity.role}
              onChange={(e) => updateConfig("identity", { ...identity, role: e.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="agent-tone">Tom de voz</label>
            <input
              id="agent-tone"
              className="field"
              value={identity.tone}
              onChange={(e) => updateConfig("identity", { ...identity, tone: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="label">Plataforma</span>
              <p className="field flex items-center text-zinc-400">Aetheron Neural Mesh</p>
            </div>
            <div>
              <label className="label" htmlFor="agent-model">Engine</label>
              <select
                id="agent-model"
                className="field"
                value={identity.model}
                onChange={(e) => updateConfig("identity", { ...identity, model: e.target.value })}
              >
                {MODEL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="agent-temperature">
              Temperatura · <span className="font-mono text-aether-300">{identity.temperature.toFixed(2)}</span>
            </label>
            <input
              id="agent-temperature"
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={identity.temperature}
              onChange={(e) => updateConfig("identity", { ...identity, temperature: Number(e.target.value) })}
              className="w-full accent-aether-500"
            />
          </div>
          <div>
            <label className="label" htmlFor="agent-top-p">
              Top-p · <span className="font-mono text-aether-300">{(identity.topP ?? 1).toFixed(2)}</span>
            </label>
            <input
              id="agent-top-p"
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={identity.topP ?? 1}
              onChange={(e) => updateConfig("identity", { ...identity, topP: Number(e.target.value) })}
              className="w-full accent-aether-500"
            />
            <p className="mt-1 text-[11px] text-zinc-600">Ajuste temperatura ou top-p, não os dois ao mesmo tempo: valores baixos deixam as respostas mais determinísticas.</p>
          </div>
          <Toggle
            label="Roteamento automático de engines"
            description="Aetheron Swift para respostas rápidas, Aetheron Core Deep para código e raciocínio profundo, a engine escolhida para o resto."
            checked={identity.routing === "auto"}
            onChange={(on) => updateConfig("identity", { ...identity, routing: on ? "auto" : "fixed" })}
          />
          <Toggle
            label="Agente público"
            description="Outros usuários podem visualizar e testar (somente leitura)."
            checked={config.isPublic}
            onChange={(isPublic) => updateConfig("isPublic", isPublic)}
          />
        </ConfigModule>

        <ConfigModule title="Instruções de Sistema" icon={ScrollText} highlight={flash.includes("instructions")}>
          <textarea
            aria-label="Instruções de sistema"
            className="field scroll-thin min-h-[160px] resize-y font-mono text-xs leading-relaxed"
            value={config.instructions}
            maxLength={20_000}
            onChange={(e) => updateConfig("instructions", e.target.value)}
          />
          <p className="text-right font-mono text-[10px] text-zinc-600">{config.instructions.length}/20000</p>
        </ConfigModule>

        <ConfigModule title="Memória Lógica" icon={Brain} badge={memory.mode} highlight={flash.includes("memory")}>
          <div className="grid grid-cols-2 gap-1.5">
            {MEMORY_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => updateConfig("memory", { ...memory, mode: m.id })}
                className={
                  memory.mode === m.id
                    ? "rounded-lg border border-aether-500/70 bg-aether-500/15 px-2 py-1.5 text-xs text-aether-200"
                    : "rounded-lg border border-rim px-2 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
                }
              >
                {m.label}
              </button>
            ))}
          </div>
          <div>
            <label className="label" htmlFor="memory-window">
              Janela de contexto · <span className="font-mono text-aether-300">{memory.windowSize} msgs</span>
            </label>
            <input
              id="memory-window"
              type="range"
              min={1}
              max={100}
              value={memory.windowSize}
              disabled={memory.mode === "none"}
              onChange={(e) => updateConfig("memory", { ...memory, windowSize: Number(e.target.value) })}
              className="w-full accent-aether-500 disabled:opacity-30"
            />
          </div>
        </ConfigModule>

        <ConfigModule title="Base de Conhecimento RAG" icon={Database} badge={`${config.knowledge.length} docs`}>
          <KnowledgeUploader />
        </ConfigModule>

        <ConfigModule title="Ferramentas / APIs" icon={Wrench} badge={`${enabledTools} ativas`} highlight={flash.includes("tools")}>
          {config.tools.map((tool) => (
            <Toggle
              key={tool.id}
              label={tool.name}
              description={tool.description}
              checked={tool.enabled}
              onChange={(enabled) =>
                updateConfig(
                  "tools",
                  config.tools.map((t) => (t.id === tool.id ? { ...t, enabled } : t)),
                )
              }
            />
          ))}
        </ConfigModule>

        <ConfigModule title="Regras de Segurança" icon={ShieldCheck} highlight={flash.includes("safety")}>
          <Toggle
            label="Bloquear dados pessoais (PII)"
            description="Impede o agente de expor ou solicitar dados sensíveis."
            checked={safety.blockPII}
            onChange={(blockPII) => updateConfig("safety", { ...safety, blockPII })}
          />
          <Toggle
            label="Exigir citações"
            description="Respostas baseadas no RAG devem citar a fonte."
            checked={safety.requireCitations}
            onChange={(requireCitations) => updateConfig("safety", { ...safety, requireCitations })}
          />
          <div>
            <label className="label" htmlFor="forbidden-topics">Tópicos proibidos (separados por vírgula)</label>
            <input
              id="forbidden-topics"
              className="field"
              placeholder="ex.: política, aconselhamento médico"
              value={safety.forbiddenTopics.join(", ")}
              onChange={(e) =>
                updateConfig("safety", {
                  ...safety,
                  forbiddenTopics: e.target.value.split(",").map((t) => t.trimStart()).filter((t, i, arr) => t || i === arr.length - 1),
                })
              }
            />
          </div>
          <div>
            <label className="label" htmlFor="max-tokens">Tamanho máximo da resposta</label>
            <input
              id="max-tokens"
              type="number"
              min={256}
              max={32000}
              step={256}
              className="field font-mono"
              value={safety.maxOutputTokens}
              onChange={(e) =>
                updateConfig("safety", {
                  ...safety,
                  maxOutputTokens: Math.min(32000, Math.max(256, Number(e.target.value) || 256)),
                })
              }
            />
          </div>
        </ConfigModule>
      </div>
    </Panel>
  );
}
