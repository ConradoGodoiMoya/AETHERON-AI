import { NextResponse } from "next/server";
import { z } from "zod";
import { osFileSchema, OS_LIMITS } from "@/lib/os/files";
import type { OsFile, OsStreamEvent } from "@/lib/os/types";
import { streamOsGeneration, type OsRunOutcome } from "@/lib/server/os/generator";
import { commitGeneration, createProject, getProject, insertOsMessage, loadFiles, loadMessages } from "@/lib/server/os/repo";
import { consumeCredit, getCredits, NoCreditsError } from "@/lib/server/credits";
import { sseResponse } from "@/lib/server/sse";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Vercel limit: 300 s on Hobby; raise to 800 on Pro (Fluid Compute) for very large SaaS builds.
export const maxDuration = 300;

const requestSchema = z.object({
  projectId: z.string().uuid().nullish(),
  prompt: z.string().min(1).max(8000),
  errors: z.array(z.string().max(2000)).max(20).default([]),
  /** "hardware" = Robótica: CAD + firmware first; software only when asked. */
  workspace: z.enum(["saas", "hardware"]).default("saas"),
  /** Automatic continuation of a build that stopped at the time budget (see generator). */
  continueBuild: z.boolean().default(false),
  screens: z.array(z.string().max(120)).max(40).optional(),
  // Local mode only: the client is the source of truth for files and history.
  files: z.array(osFileSchema).max(OS_LIMITS.maxFiles).default([]),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(20_000) }))
    .max(40)
    .default([]),
});

/**
 * POST /api/os/generate — Server-Sent Events.
 * Authenticated: creates/loads the project, reads files + history from the database and
 * commits the generated changes as a new revision when the stream ends.
 */
export async function POST(req: Request) {
  const auth = await resolveAuth();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const parsed = requestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload inválido", issues: parsed.error.flatten() }, { status: 400 });
  }
  const body = parsed.data;

  // Credit gate: an empty balance blocks the run before any work (or AI cost) starts.
  try {
    const balance = await getCredits(auth);
    if (balance.remaining <= 0) {
      return NextResponse.json({ error: new NoCreditsError().message, code: "no_credits", balance }, { status: 402 });
    }
  } catch (err) {
    console.error("[api/os/generate] credits", err);
    return NextResponse.json({ error: "Não foi possível verificar seus créditos." }, { status: 500 });
  }

  let projectId: string | null = null;
  let files: OsFile[] = body.files;
  let history = body.history;

  if (auth.mode === "authenticated") {
    const db = auth.supabase;
    try {
      if (body.projectId) {
        if (!(await getProject(db, body.projectId))) {
          return NextResponse.json({ error: "Projeto não encontrado." }, { status: 404 });
        }
        projectId = body.projectId;
        files = await loadFiles(db, projectId);
        history = (await loadMessages(db, projectId, 16)).map(({ role, content }) => ({ role, content }));
        await db.from("os_projects").update({ status: "generating" }).eq("id", projectId);
      } else {
        projectId = await createProject(db, body.prompt.slice(0, 60), body.prompt);
        files = [];
        history = [];
      }
      if (!body.continueBuild) await insertOsMessage(db, { project_id: projectId, role: "user", content: body.prompt });
    } catch (err) {
      console.error("[api/os/generate] load", err);
      return NextResponse.json({ error: "Falha ao carregar o projeto." }, { status: 500 });
    }
  }

  const outcome: OsRunOutcome = { summary: "", blueprint: null, written: new Map(), deleted: new Set(), thoughts: "", partial: false, incomplete: false };

  async function* events(): AsyncGenerator<OsStreamEvent> {
    yield { type: "project", projectId };
    let failed = false;
    try {
      for await (const event of streamOsGeneration({ prompt: body.prompt, files, errors: body.errors, history, workspace: body.workspace, continueBuild: body.continueBuild, screens: body.screens, signal: req.signal }, outcome)) {
        if (event.type === "error") failed = true;
        yield event;
      }
      // One credit per completed generation that produced or changed files: the parts of a long
      // build are charged once, when it finishes.
      if (!failed && !outcome.partial && !outcome.incomplete && (outcome.written.size > 0 || outcome.deleted.size > 0 || body.continueBuild) && auth) {
        try {
          const balance = await consumeCredit(auth, body.workspace === "hardware" ? "robotica" : "saas", projectId);
          yield { type: "credits", ...balance };
        } catch (err) {
          if (!(err instanceof NoCreditsError)) console.error("[api/os/generate] debit", err);
        }
      }
    } catch (err) {
      failed = true;
      throw err;
    } finally {
      // Commit what was generated, even on disconnect — partial work is still a valid revision.
      if (auth?.mode === "authenticated" && projectId) {
        try {
          await commitGeneration(auth.supabase, projectId, {
            written: [...outcome.written.values()],
            deleted: [...outcome.deleted],
            blueprint: outcome.blueprint,
            status: failed ? "error" : outcome.partial ? "generating" : "ready",
          });
          await insertOsMessage(auth.supabase, {
            project_id: projectId,
            role: "assistant",
            content: outcome.summary || (failed ? "A geração foi interrompida." : ""),
            thought_process: outcome.thoughts ? [{ kind: "thought", detail: outcome.thoughts }] : [],
            changed_paths: [...outcome.written.keys(), ...outcome.deleted],
          });
        } catch (err) {
          console.error("[api/os/generate] commit", err);
        }
      }
    }
  }

  return sseResponse(events());
}
