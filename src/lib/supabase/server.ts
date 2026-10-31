import "server-only";
import { cookies } from "next/headers";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "./config";

type CookieToSet = { name: string; value: string; options: CookieOptions };

/** Per-request client bound to the caller's session cookies — every query runs under RLS as that user. */
export function getServerSupabase(): SupabaseClient {
  const cookieStore = cookies();
  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet: CookieToSet[]) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: the middleware refreshes the session instead.
        }
      },
    },
  });
}

export type AuthContext =
  | { mode: "authenticated"; supabase: SupabaseClient; user: User }
  | { mode: "local" };

/**
 * Resolves who is calling an API route.
 * - Supabase configured → a valid session is mandatory (`null` = reject with 401).
 * - Not configured → "local" mode for offline development only; refused in production.
 */
export async function resolveAuth(): Promise<AuthContext | null> {
  if (!isSupabaseConfigured()) {
    return process.env.NODE_ENV === "production" ? null : { mode: "local" };
  }
  const supabase = getServerSupabase();
  // getUser() re-validates the JWT with Supabase Auth (getSession() would trust the cookie blindly).
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { mode: "authenticated", supabase, user: data.user };
}
