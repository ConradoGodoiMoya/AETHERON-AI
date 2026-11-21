import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "@/lib/supabase/config";

type CookieToSet = { name: string; value: string; options: CookieOptions };

/** Pages anyone can open: the landing page (exact "/"), example projects, sign-in, sign-up and the OAuth callback. */
const PUBLIC_PREFIXES = ["/exemplos", "/login", "/register", "/auth", "/brand", "/termos", "/privacidade"];
const AUTH_PAGES = ["/login", "/register"];

/** Refreshes the Supabase session cookie on every request and gates the app pages behind login. */
export async function middleware(request: NextRequest) {
  if (!isSupabaseConfigured()) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet: CookieToSet[]) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isApi = path.startsWith("/api/");
  const isPublic = path === "/" || PUBLIC_PREFIXES.some((p) => path.startsWith(p));

  // API routes answer 401 themselves; pages redirect to login.
  if (!user && !isApi && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  // Signed-in users skip the login/register screens.
  if (user && AUTH_PAGES.some((p) => path.startsWith(p))) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  // Payment webhooks are server-to-server (no session cookie): skip the auth round trip.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/webhooks/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
