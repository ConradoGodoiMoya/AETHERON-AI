import { z } from "zod";
import { normalizeModel } from "./defaults";

/** Server-side validation of the agent config received from the client. */
export const agentConfigSchema = z.object({
  agentId: z.string().uuid(),
  identity: z.object({
    name: z.string().min(1).max(80),
    description: z.string().max(500),
    role: z.string().max(200),
    tone: z.string().max(200),
    // Older saved configs carried vendor ids; every agent now runs on the Aetheron engine.
    provider: z.enum(["anthropic", "openai", "aetheron"]).transform((): "aetheron" => "aetheron"),
    model: z.string().regex(/^[a-z0-9.\-]+$/i).max(64).transform(normalizeModel),
    temperature: z.number().min(0).max(2),
    topP: z.number().min(0.05).max(1).optional(),
    routing: z.enum(["auto", "fixed"]).default("auto"),
  }),
  instructions: z.string().max(20_000),
  isPublic: z.boolean(),
  memory: z.object({
    mode: z.enum(["none", "buffer", "summary", "vector"]),
    windowSize: z.number().int().min(1).max(100),
  }),
  knowledge: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().max(255),
        size: z.number(),
        type: z.string(),
        status: z.enum(["uploading", "indexed", "stored-local", "error"]),
        chunks: z.number().optional(),
        error: z.string().optional(),
      }),
    )
    .max(200),
  tools: z
    .array(
      z.object({
        id: z.enum(["calculator", "current_time", "knowledge_search", "http_fetch"]),
        name: z.string(),
        description: z.string(),
        enabled: z.boolean(),
      }),
    )
    .max(20),
  safety: z.object({
    blockPII: z.boolean(),
    requireCitations: z.boolean(),
    forbiddenTopics: z.array(z.string().max(100)).max(50),
    maxOutputTokens: z.number().int().min(256).max(32_000),
  }),
});

export const chatHistorySchema = z
  .array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().min(1).max(32_000),
    }),
  )
  .min(1)
  .max(200);

/**
 * POST /api/agent/run. Authenticated mode loads config + history from the database;
 * `draft` and `history` are only honoured in local (no-Supabase, non-production) mode.
 */
export const agentRunRequestSchema = z.object({
  agentId: z.string().uuid(),
  sessionId: z.string().uuid().nullish(),
  message: z.string().min(1).max(32_000),
  draft: agentConfigSchema.optional(),
  // Prior turns only (the new message is `message`), so an empty history is valid.
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(32_000) }))
    .max(200)
    .optional(),
});

export const copilotRequestSchema = z.object({
  config: agentConfigSchema,
  messages: chatHistorySchema,
});

export const agentPatchSchema = z
  .object({
    identity: z
      .object({
        name: z.string().max(80),
        description: z.string().max(500),
        role: z.string().max(200),
        tone: z.string().max(200),
        temperature: z.number().min(0).max(2),
        topP: z.number().min(0.05).max(1),
      })
      .partial()
      .optional(),
    instructions: z.string().max(20_000).optional(),
    memory: z
      .object({
        mode: z.enum(["none", "buffer", "summary", "vector"]),
        windowSize: z.number().int().min(1).max(100),
      })
      .partial()
      .optional(),
    tools: z
      .object({
        calculator: z.boolean(),
        current_time: z.boolean(),
        knowledge_search: z.boolean(),
        http_fetch: z.boolean(),
      })
      .partial()
      .optional(),
    safety: z
      .object({
        blockPII: z.boolean(),
        requireCitations: z.boolean(),
        forbiddenTopics: z.array(z.string().max(100)).max(50),
        maxOutputTokens: z.number().int().min(256).max(32_000),
      })
      .partial()
      .optional(),
  })
  .strict();
