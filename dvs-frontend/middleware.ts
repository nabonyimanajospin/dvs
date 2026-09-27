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
      if (!looksLikeJwt(accessToken)) {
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

  const connectSources = ["'self'", apiOrigin, "http://localhost:8000", "http://127.0.0.1:8000"];
  if (!isProd) {
    connectSources.push("ws://localhost:3000", "ws://127.0.0.1:3000");
  }

  const cspHeader = [
    "default-src 'self'",
    `connect-src ${connectSources.join(" ")}`,
    `script-src 'self' 'nonce-${nonce}' ${isProd ? "" : "'unsafe-eval' 'unsafe-inline'"}`,
    `style-src 'self' 'nonce-${nonce}' ${isProd ? "" : "'unsafe-inline'"}`,
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  // Set response headers for client and upstream consumption
  response.headers.set("Content-Security-Policy", cspHeader);
  response.headers.set("x-nonce", nonce);
  return response;
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|brand).*)",
  ],
};
