"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createDefaultAgent, normalizeModel } from "@/lib/agent/defaults";
import type {
  AgentConfig,
  AgentConfigPatch,
  ChatMessage,
  CoreStatus,
  KnowledgeFile,
  LogEntry,
} from "@/lib/agent/types";

const uid = () => Math.random().toString(36).slice(2, 10);

export type AuthState =
  | { mode: "unknown" }
  | { mode: "local" }
  | { mode: "authenticated"; email: string };

interface StudioState {
  config: AgentConfig;
  /** True when the config changed since the last successful save. */
  dirty: boolean;
  auth: AuthState;
  sessionId: string | null;
  coreStatus: CoreStatus;
  logs: LogEntry[];
  playground: ChatMessage[];
  copilot: ChatMessage[];
  /** Section keys flashed after a co-pilot patch, so the UI can highlight what changed. */
  recentlyPatched: string[];

  updateConfig: <K extends keyof AgentConfig>(key: K, value: AgentConfig[K]) => void;
  applyPatch: (patch: AgentConfigPatch) => void;
  loadConfig: (config: AgentConfig) => void;
  markSaved: () => void;
  setAuth: (auth: AuthState) => void;
  setSessionId: (id: string | null) => void;
  upsertKnowledge: (file: KnowledgeFile) => void;
  removeKnowledge: (id: string) => void;
  setCoreStatus: (status: CoreStatus) => void;
  /** Returns the new entry id so streamed text can be appended to it. */
  pushLog: (entry: Omit<LogEntry, "id" | "ts">) => string;
  appendLogDetail: (id: string, text: string) => void;
  clearLogs: () => void;
  pushPlayground: (msg: Omit<ChatMessage, "id">) => string;
  appendPlayground: (id: string, text: string) => void;
  setPlaygroundContent: (id: string, content: string) => void;
  resetPlayground: () => void;
  pushCopilot: (msg: Omit<ChatMessage, "id">) => void;
  resetAgent: () => void;
}

export const useStudio = create<StudioState>()(
  persist(
    (set) => ({
      config: createDefaultAgent(),
      dirty: true,
      auth: { mode: "unknown" },
      sessionId: null,
      coreStatus: "idle",
      logs: [],
      playground: [],
      copilot: [
        {
          id: "welcome",
          role: "assistant",
          content:
            "Olá, sou o Co-piloto Aetheron. Descreva o agente que você quer construir — função, tom, ferramentas e regras — e eu ajusto a configuração em tempo real.",
        },
      ],
      recentlyPatched: [],

      updateConfig: (key, value) => set((s) => ({ config: { ...s.config, [key]: value }, dirty: true })),

      applyPatch: (patch) =>
        set((s) => {
          const c = s.config;
          return {
            dirty: true,
            recentlyPatched: Object.keys(patch),
            config: {
              ...c,
              identity: { ...c.identity, ...patch.identity },
              instructions: patch.instructions ?? c.instructions,
              memory: { ...c.memory, ...patch.memory },
              safety: { ...c.safety, ...patch.safety },
              tools: c.tools.map((t) =>
                patch.tools && t.id in patch.tools ? { ...t, enabled: Boolean(patch.tools[t.id]) } : t,
              ),
            },
          };
        }),

      loadConfig: (config) => set({ config, dirty: false, sessionId: null, playground: [], logs: [] }),
      markSaved: () => set({ dirty: false }),
      setAuth: (auth) => set({ auth }),
      setSessionId: (sessionId) => set({ sessionId }),

      upsertKnowledge: (file) =>
        set((s) => {
          const exists = s.config.knowledge.some((k) => k.id === file.id);
          const knowledge = exists
            ? s.config.knowledge.map((k) => (k.id === file.id ? file : k))
            : [...s.config.knowledge, file];
          return { config: { ...s.config, knowledge } };
        }),

      removeKnowledge: (id) =>
        set((s) => ({ config: { ...s.config, knowledge: s.config.knowledge.filter((k) => k.id !== id) } })),

      setCoreStatus: (coreStatus) => set({ coreStatus }),

      pushLog: (entry) => {
        const id = uid();
        set((s) => ({ logs: [...s.logs, { ...entry, id, ts: Date.now() }].slice(-300) }));
        return id;
      },
      appendLogDetail: (id, text) =>
        set((s) => ({ logs: s.logs.map((l) => (l.id === id ? { ...l, detail: (l.detail ?? "") + text } : l)) })),
      clearLogs: () => set({ logs: [] }),

      pushPlayground: (msg) => {
        const id = uid();
        set((s) => ({ playground: [...s.playground, { ...msg, id }] }));
        return id;
      },
      appendPlayground: (id, text) =>
        set((s) => ({ playground: s.playground.map((m) => (m.id === id ? { ...m, content: m.content + text } : m)) })),
      setPlaygroundContent: (id, content) =>
        set((s) => ({ playground: s.playground.map((m) => (m.id === id ? { ...m, content } : m)) })),
      resetPlayground: () => set({ playground: [], sessionId: null }),

      pushCopilot: (msg) => set((s) => ({ copilot: [...s.copilot, { ...msg, id: uid() }] })),

      resetAgent: () => set({ config: createDefaultAgent(), dirty: true, playground: [], logs: [], sessionId: null }),
    }),
    {
      name: "aetheron-studio",
      version: 4,
      migrate: (persisted: unknown, version: number): Pick<StudioState, "config" | "copilot"> => {
        const state = persisted as Partial<Pick<StudioState, "config" | "copilot">> | undefined;
        // v1 configs lacked description/temperature/isPublic and used non-UUID ids — start fresh.
        if (version < 2 || !state?.config) return { config: createDefaultAgent(), copilot: [] };
        const identity = state.config.identity;
        return {
          config: {
            ...state.config,
            identity: {
              ...identity,
              routing: identity.routing ?? "auto", // v3: engine routing
              provider: "aetheron", // v4: single platform engine, public engine ids only
              model: normalizeModel(identity.model),
            },
          },
          copilot: state.copilot ?? [],
        };
      },
      // Rehydrated in StudioShell after mount, so SSR markup matches the first client render.
      skipHydration: true,
      partialize: (s) => ({ config: s.config, copilot: s.copilot.slice(-40) }),
    },
  ),
);
