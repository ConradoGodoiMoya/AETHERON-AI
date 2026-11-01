import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { getServerSupabase } from "@/lib/supabase/server";

const OTP_TYPES: EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

/**
 * Landing for OAuth (Google/Microsoft), e-mail confirmation and magic links.
 *  - `?code=` (PKCE): exchanged for a session cookie. The code verifier lives in the browser that
 *    started the flow; a confirmation link opened elsewhere (phone, other browser) cannot be
 *    exchanged, but Supabase has already confirmed the e-mail, so the user is sent to log in.
 *  - `?token_hash=&type=`: verified server-side, works in any browser.
 *  - `?error=`: provider/Supabase failure, forwarded to the login screen with a reason.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = url.searchParams.get("next") ?? "/dashboard";
  // Only allow same-site relative redirects (prevents open redirects).
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const toLogin = (reason: string) => NextResponse.redirect(new URL(`/login?error=${reason}`, url.origin));

  const providerError = url.searchParams.get("error_code") ?? url.searchParams.get("error");
  if (providerError) {
    console.warn("[auth/callback]", providerError, url.searchParams.get("error_description"));
    return toLogin(/expired/i.test(providerError) ? "link_expired" : /access_denied/i.test(providerError) ? "denied" : "provider");
  }

  const supabase = getServerSupabase();

  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) return NextResponse.redirect(new URL(safeNext, url.origin));
    console.warn("[auth/callback] verifyOtp", error.message);
    return toLogin(/expired|invalid/i.test(error.message) ? "link_expired" : "auth");
  }

  const code = url.searchParams.get("code");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(safeNext, url.origin));
    console.warn("[auth/callback] exchange", error.message);
    if (/code verifier|both auth code and code verifier/i.test(error.message)) {
      // Confirmation link opened in another browser: e-mail is confirmed, the session just
      // could not be created here.
      return NextResponse.redirect(new URL("/login?confirmed=1", url.origin));
    }
    return toLogin(/expired|invalid/i.test(error.message) ? "link_expired" : "auth");
  }

  return toLogin("auth");
}
