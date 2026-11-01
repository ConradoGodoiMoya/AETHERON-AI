"use client";

import { useEffect, useState } from "react";
import { supabaseAnonKey, supabaseUrl } from "./config";

/** Sign-in methods switched on in Supabase (Authentication → Providers). */
export interface AuthProviders {
  google: boolean;
  azure: boolean;
  email: boolean;
  phone: boolean;
}

interface SettingsResponse {
  external?: Partial<Record<keyof AuthProviders, boolean>>;
}

/**
 * Reads the project's public auth settings once, so buttons for providers that are not enabled
 * never send the user to Supabase's raw "provider is not enabled" error page.
 * `null` while loading (or when the request fails: buttons then behave as before).
 */
export function useAuthProviders(enabled: boolean): AuthProviders | null {
  const [providers, setProviders] = useState<AuthProviders | null>(null);

  useEffect(() => {
    if (!enabled || !supabaseUrl) return;
    const controller = new AbortController();
    fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey }, signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<SettingsResponse>) : null))
      .then((data) => {
        const ext = data?.external;
        if (ext) setProviders({ google: !!ext.google, azure: !!ext.azure, email: ext.email !== false, phone: !!ext.phone });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [enabled]);

  return providers;
}
