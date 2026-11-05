import "server-only";
import type { TypeError } from "./typecheck";

/**
 * AETHERON OS · Database gate
 *
 * Runs a generated project's migrations, in order, on a real Postgres embedded in the process, with
 * Supabase's own schemas stubbed. A migration that does not run leaves the customer with no system
 * at all, and neither the compiler nor a text check can see that.
 */

const SUPABASE_STUBS = `
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
  create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
  create role authenticated; create role anon; create role service_role;
  create publication supabase_realtime;
`;
/** Available on Supabase but not in the embedded Postgres: says nothing about the migration itself. */
const NOT_THE_MIGRATIONS_FAULT = /extension|schema "(?!public")/i;

export async function checkMigrations(files: { path: string; content: string }[]): Promise<TypeError[]> {
  const migrations = files.filter((f) => /^supabase\/migrations\/[^/]+\.sql$/.test(f.path)).sort((a, b) => a.path.localeCompare(b.path));
  if (migrations.length === 0) return [];

  const started = Date.now();
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STUBS);
    for (const file of migrations) {
      try {
        await db.exec(file.content);
      } catch (err) {
        const { message, position } = err as { message?: string; position?: string };
        if (NOT_THE_MIGRATIONS_FAULT.test(message ?? "")) continue;
        const offset = Number(position);
        const line = Number.isFinite(offset) && offset > 0 ? file.content.slice(0, offset).split("\n").length : 1;
        return [{ path: file.path, line, message: `Erro do Postgres ao executar a migração: ${message}` }];
      }
    }
    return [];
  } finally {
    console.info(`[os/migrations] ${migrations.length} files, ${Date.now() - started} ms`);
    await db.close().catch(() => undefined);
  }
}
