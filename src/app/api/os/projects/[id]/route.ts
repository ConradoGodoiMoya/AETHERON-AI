import { NextResponse } from "next/server";
import { z } from "zod";
import { getProject, loadFiles, loadMessages } from "@/lib/server/os/repo";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/os/projects/:id — project, files and conversation. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const auth = await resolveAuth();
  if (!auth || auth.mode === "local") return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (!z.string().uuid().safeParse(params.id).success) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  try {
    const project = await getProject(auth.supabase, params.id);
    if (!project) return NextResponse.json({ error: "Projeto não encontrado." }, { status: 404 });
    const [files, messages] = await Promise.all([loadFiles(auth.supabase, params.id), loadMessages(auth.supabase, params.id)]);
    return NextResponse.json({ project, files, messages });
  } catch (err) {
    console.error("[api/os/projects/:id]", err);
    return NextResponse.json({ error: "Falha ao carregar o projeto." }, { status: 500 });
  }
}
