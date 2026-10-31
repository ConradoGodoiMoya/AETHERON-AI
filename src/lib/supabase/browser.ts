"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "./client";

/** @deprecated alias kept for existing imports — use createClient() from "./client". */
export function getBrowserSupabase(): SupabaseClient | null {
  return createClient();
}
