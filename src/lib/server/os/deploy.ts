import "server-only";
import type { OsFile } from "@/lib/os/types";
import { serverEnv } from "../env";

export interface DeployResult {
  id: string;
  url: string;
  readyState: string;
}

/** Turns a project name into a valid Vercel project slug. */
export function vercelSlug(name: string, projectId: string): string {
  const base = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `aetheron-${base || "app"}-${projectId.slice(0, 8)}`;
}

/**
 * Creates a production deployment through the Vercel REST API with inline files.
 * The token never leaves the server. The generated app's own Supabase env vars
 * must be configured in the Vercel project afterwards.
 */
export async function deployToVercel(name: string, files: OsFile[]): Promise<DeployResult> {
  const query = serverEnv.vercelTeamId ? `?teamId=${encodeURIComponent(serverEnv.vercelTeamId)}` : "";
  const res = await fetch(`https://api.vercel.com/v13/deployments${query}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serverEnv.vercelToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name,
      target: "production",
      projectSettings: { framework: "nextjs" },
      files: files.map((f) => ({ file: f.path, data: f.content, encoding: "utf-8" })),
    }),
    signal: AbortSignal.timeout(60_000),
  });

  const data = (await res.json().catch(() => ({}))) as { id?: string; url?: string; readyState?: string; error?: { message?: string } };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.message ?? `Vercel respondeu HTTP ${res.status}`);
  }
  return { id: data.id, url: `https://${data.url}`, readyState: data.readyState ?? "QUEUED" };
}
