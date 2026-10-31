import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseUrl } from "./config";

let admin: SupabaseClient | null = null;

/**
 * Supabase Admin client (SUPABASE_SERVICE_ROLE_KEY): bypasses RLS. It is the only credential
 * allowed to change credit balances (generation debits, confirmed Pix/card top-ups).
 * `server-only` makes importing this from a client component fail the build.
 */
export function getSupabaseAdmin(): SupabaseClient {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY não configurada: operações de crédito indisponíveis.");
  }
  admin ??= createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return admin;
}
