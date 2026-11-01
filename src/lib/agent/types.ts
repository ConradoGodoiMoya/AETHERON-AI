export type Provider = "aetheron";

/** Telemetry states of the 3D core: THINKING, CODING, EXECUTING (tool), RESPONDING, IDLE, ERROR. */
export type CoreStatus = "idle" | "thinking" | "coding" | "tool" | "responding" | "error";

export type RoutingMode = "auto" | "fixed";

export type MemoryMode = "none" | "buffer" | "summary" | "vector";

export interface KnowledgeFile {
  id: string;
  name: string;
  size: number;
  type: string;
  status: "uploading" | "indexed" | "stored-local" | "error";
  chunks?: number;
  error?: string;
}

export interface ToolDef {
  id: ToolId;
  name: string;
  description: string;
  enabled: boolean;
}

export type ToolId = "calculator" | "current_time" | "knowledge_search" | "http_fetch";

export interface AgentConfig {
  /** UUID — primary key of `agents` once saved. */
  agentId: string;
  identity: {
    name: string;
    description: string;
    role: string;
    tone: string;
    provider: Provider;
    model: string;
    /** Sampling temperature sent to the OpenAI model. */
    temperature: number;
    /** Nucleus sampling (top_p). Optional: agents saved before it existed use 1. */
    topP?: number;
    /** "auto" routes each turn to a realtime (gpt-4o-mini) or deep (gpt-4o) model. */
    routing: RoutingMode;
  };
  instructions: string;
  isPublic: boolean;
  memory: {
    mode: MemoryMode;
    windowSize: number;
  };
  knowledge: KnowledgeFile[];
  tools: ToolDef[];
  safety: {
    blockPII: boolean;
    requireCitations: boolean;
    forbiddenTopics: string[];
    maxOutputTokens: number;
  };
}

/** Partial update the co-pilot can apply to the agent config. */
export type AgentConfigPatch = {
  identity?: Partial<Pick<AgentConfig["identity"], "name" | "description" | "role" | "tone" | "temperature" | "topP">>;
  instructions?: string;
  memory?: Partial<AgentConfig["memory"]>;
  tools?: Partial<Record<ToolId, boolean>>;
  safety?: Partial<AgentConfig["safety"]>;
};

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export type LogKind = "thought" | "tool" | "system" | "error" | "response";

export interface LogEntry {
  id: string;
  ts: number;
  kind: LogKind;
  title: string;
  detail?: string;
}

export type TraceEntry = Omit<LogEntry, "id" | "ts">;

/** Server-Sent Events emitted by POST /api/agent/run (one JSON object per `data:` line). */
export type AgentStreamEvent =
  | { type: "session"; sessionId: string | null }
  | { type: "route"; tier: "realtime" | "standard" | "deep"; engine: string; reason: string }
  | { type: "status"; status: CoreStatus }
  | { type: "thought_start" }
  | { type: "thought_delta"; text: string }
  | { type: "text_delta"; text: string }
  | { type: "trace"; entry: TraceEntry }
  | { type: "done"; reply: string; mock?: boolean }
  | { type: "error"; message: string };

/** Response contract of POST /api/copilot */
export interface CopilotResponse {
  reply: string;
  patch: AgentConfigPatch | null;
  mock?: boolean;
}

export interface AgentSummary {
  id: string;
  name: string;
  updatedAt: string;
}
