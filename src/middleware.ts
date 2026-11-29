import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { safeRedirectPath } from "@/lib/auth/redirect";

/**
 * Cheap gate for /dashboard: redirects when no session cookie is present. This
 * only checks presence (the edge runtime cannot query the database). The real
 * session check, with expiry and revocation, happens in server components and
 * API handlers via getCurrentUser()/requireUser().
 */
export function middleware(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();

  const target = safeRedirectPath(request.nextUrl.pathname + request.nextUrl.search);
  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", target);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
