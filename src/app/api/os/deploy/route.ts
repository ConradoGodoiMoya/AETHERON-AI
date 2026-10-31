import { NextResponse } from "next/server";
import { z } from "zod";
import { hasVercel } from "@/lib/server/env";
import { deployToVercel, vercelSlug } from "@/lib/server/os/deploy";
import { getProject, loadFiles, recordDeployment } from "@/lib/server/os/repo";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** POST /api/os/deploy — publishes the latest revision of a project to Vercel. */
export async function POST(req: Request) {
  const auth = await resolveAuth();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (auth.mode === "local") {
    return NextResponse.json({ error: "Publicação requer login (Supabase) para registrar o projeto." }, { status: 409 });
  }
  if (!hasVercel()) {
    return NextResponse.json({ error: "Deploy indisponível: defina VERCEL_TOKEN no servidor." }, { status: 501 });
  }

  const parsed = z.object({ projectId: z.string().uuid() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "projectId inválido" }, { status: 400 });

  const db = auth.supabase;
  const project = await getProject(db, parsed.data.projectId);
  if (!project) return NextResponse.json({ error: "Projeto não encontrado." }, { status: 404 });

  const files = await loadFiles(db, project.id);
  if (!files.some((f) => f.path === "package.json")) {
    return NextResponse.json({ error: "O projeto ainda não tem package.json — gere-o antes de publicar." }, { status: 422 });
  }

  try {
    const result = await deployToVercel(vercelSlug(project.name, project.id), files);
    await recordDeployment(db, { project_id: project.id, external_id: result.id, url: result.url, status: "building", revision: project.revision });
    await db.from("os_projects").update({ status: "deployed" }).eq("id", project.id);
    return NextResponse.json({
      url: result.url,
      state: result.readyState,
      note: "Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no projeto Vercel do app publicado.",
    });
  } catch (err) {
    console.error("[api/os/deploy]", err);
    await recordDeployment(db, { project_id: project.id, external_id: null, url: null, status: "error", revision: project.revision }).catch(() => {});
    return NextResponse.json({ error: err instanceof Error ? err.message : "Falha no deploy." }, { status: 502 });
  }
}
