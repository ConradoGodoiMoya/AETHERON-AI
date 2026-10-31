import { NextResponse } from "next/server";
import { listProjects } from "@/lib/server/os/repo";
import { hasVercel } from "@/lib/server/env";
import { resolveAuth } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/os/projects — the caller's SaaS projects (+ which capabilities are configured). */
export async function GET() {
  const auth = await resolveAuth();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (auth.mode === "local") return NextResponse.json({ mode: "local", projects: [], canDeploy: false });

  try {
    return NextResponse.json({
      mode: "authenticated",
      email: auth.user.email,
      projects: await listProjects(auth.supabase),
      canDeploy: hasVercel(),
    });
  } catch (err) {
    console.error("[api/os/projects]", err);
    return NextResponse.json({ error: "Falha ao listar projetos." }, { status: 500 });
  }
}
