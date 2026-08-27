import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function looksLikeJwt(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  return parts.length === 3 && parts.every((part) => part.length > 0);
}

/**
 * Fast edge guard: require a JWT-shaped auth cookie before serving protected app routes.
 * Role, terms, and password gates still run in client providers; the API remains the source of truth.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/student/dashboard")) {
    const studentToken = request.cookies.get("student_access_token")?.value;
    if (!looksLikeJwt(studentToken)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/student/login";
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  const isProtected =
    pathname.startsWith("/dashboard") || pathname.startsWith("/admin");

  if (!isProtected) {
    return NextResponse.next();
  }

  const accessToken = request.cookies.get("access_token")?.value;
  if (!looksLikeJwt(accessToken)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = pathname.startsWith("/admin") ? "/dvs-admin" : "/login";
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*", "/student/dashboard/:path*"],
};
