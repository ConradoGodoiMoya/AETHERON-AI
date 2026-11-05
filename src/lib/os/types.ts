import type { CoreStatus } from "@/lib/agent/types";

export interface OsFile {
  path: string;
  language: string;
  content: string;
}

export interface OsBlueprint {
  name: string;
  description: string;
  entities: { name: string; fields: string[] }[];
  screens: string[];
  roles: string[];
}

export type OsDevice = "desktop" | "tablet" | "mobile";

export interface OsChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  changedPaths?: string[];
}

export interface OsProjectSummary {
  id: string;
  name: string;
  status: string;
  updatedAt: string;
}

/** One architecture-completeness check of a generated project (see lib/os/builder.ts). */
export interface OsAuditItem {
  id: string;
  label: string;
  ok: boolean;
  hint: string;
}

/** Server-Sent Events emitted by POST /api/os/generate. */
export type OsStreamEvent =
  | { type: "project"; projectId: string | null }
  | { type: "status"; status: CoreStatus }
  | { type: "thought_start" }
  | { type: "thought_delta"; text: string }
  | { type: "text_delta"; text: string }
  | { type: "blueprint"; blueprint: OsBlueprint }
  | { type: "file_start"; path: string }
  | { type: "file"; file: OsFile }
  | { type: "file_delete"; path: string }
  /** Self-healing loop: a generated file failed validation and was sent back for correction. */
  | { type: "heal"; path: string; attempt: number; diagnostics: string; accepted: boolean }
  | { type: "audit"; items: OsAuditItem[] }
  /** Balance after the credit for this generation was debited. */
  | { type: "credits"; plan: "free" | "starter" | "pro" | "enterprise"; remaining: number; monthly: number }
  | { type: "done"; summary: string; changedPaths: string[]; mock?: boolean; /** Stopped at the time budget; the client continues it. */ partial?: boolean; /** Ended with items missing: not charged. */ incomplete?: boolean }
  | { type: "error"; message: string };

/** The file the live preview renders. */
export const PREVIEW_ENTRY = "preview.html";
