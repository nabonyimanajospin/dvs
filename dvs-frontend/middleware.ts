import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function looksLikeJwt(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  return parts.length === 3 && parts.every((part) => part.length > 0);
}

/**
 * Fast edge guard + Dynamic Nonce CSP Header Injector:
 * Generates a cryptographic nonce per request, injects x-nonce into request/response,
 * and sets strict nonce-based Content-Security-Policy headers for styles and scripts.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);

  let response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  // Auth routing checks
  if (pathname.startsWith("/student/dashboard")) {
    const studentToken = request.cookies.get("student_access_token")?.value;
    if (!looksLikeJwt(studentToken)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/student/login";
      loginUrl.searchParams.set("next", pathname);
      response = NextResponse.redirect(loginUrl);
    }
  } else {
    const isProtected = pathname.startsWith("/dashboard") || pathname.startsWith("/admin");
    if (isProtected) {
      const accessToken = request.cookies.get("access_token")?.value;
      const refreshToken = request.cookies.get("refresh_token")?.value;
      if (!looksLikeJwt(accessToken) && !looksLikeJwt(refreshToken)) {
        const loginUrl = request.nextUrl.clone();
        loginUrl.pathname = pathname.startsWith("/admin") ? "/dvs-admin" : "/login";
        loginUrl.searchParams.set("next", pathname);
        response = NextResponse.redirect(loginUrl);
      }
    }
  }

  // Dynamic Nonce-based CSP Policy Construction
  const isProd = process.env.NODE_ENV === "production";
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";
  let apiOrigin = "http://127.0.0.1:8000";
  try {
    apiOrigin = new URL(apiBase).origin;
  } catch {
    /* default fallback */
  }

  const connectSources = ["'self'", apiOrigin, "http://localhost:8000", "http://127.0.0.1:8000", "https://accounts.google.com"];
  if (!isProd) {
    connectSources.push("ws://localhost:3000", "ws://127.0.0.1:3000");
  }

  const cspHeader = [
    "default-src 'self'",
    `connect-src ${connectSources.join(" ")}`,
    `script-src 'self' 'nonce-${nonce}' https://accounts.google.com ${isProd ? "" : "'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline' https://accounts.google.com",
    "frame-src https://accounts.google.com blob:",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  // Next reads this request header to nonce its own hydration scripts. Merely
  // setting x-nonce leaves those scripts blocked by the response policy.
  requestHeaders.set("Content-Security-Policy", cspHeader);
  if (!response.headers.has("location")) {
    response = NextResponse.next({ request: { headers: requestHeaders } });
  }
  response.headers.set("Content-Security-Policy", cspHeader);
  response.headers.set("x-nonce", nonce);
  return response;
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|brand).*)",
  ],
};
