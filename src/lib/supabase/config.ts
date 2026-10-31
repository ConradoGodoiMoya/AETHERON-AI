/** Public Supabase settings (safe for the browser: the anon key is protected by RLS). */
export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/**
 * Dev-only switch: NEXT_PUBLIC_AETHERON_DISABLE_AUTH=true skips login and runs the app in
 * local mode (no database persistence). Ignored in production builds.
 */
export const authDisabled =
  process.env.NEXT_PUBLIC_AETHERON_DISABLE_AUTH === "true" && process.env.NODE_ENV !== "production";

export const isSupabaseConfigured = () => !authDisabled && supabaseUrl.length > 0 && supabaseAnonKey.length > 0;
