import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Fast edge guard: require an access cookie before serving protected app routes.
 * Full role/terms checks run in client providers.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/student/dashboard")) {
    const studentToken = request.cookies.get("student_access_token")?.value;
    if (!studentToken) {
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
  if (!accessToken) {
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
