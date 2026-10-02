from fastapi import Request


async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-Permitted-Cross-Domain-Policies"] = "none"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = (
        "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
    )
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"

    # Authenticated data, unlock responses, and PDF credentials must not survive
    # logout in browser/proxy caches. Public aggregate endpoints retain their policy.
    if (
        request.method not in {"GET", "HEAD", "OPTIONS"}
        or request.cookies.get("access_token")
        or request.cookies.get("student_access_token")
        or request.headers.get("authorization")
        or request.url.path.endswith(("/pdf", "/download"))
    ):
        response.headers["Cache-Control"] = "no-store"

    # Build CSP dynamically so it works in both dev (localhost) and production
    from app.core.config import settings
    api_origin = settings.VERIFY_BASE_URL.rsplit("/verify", 1)[0] if "/verify" in settings.VERIFY_BASE_URL else ""
    extra_src = f" {api_origin}" if api_origin and "localhost" not in api_origin else " http://localhost:8000 http://127.0.0.1:8000"
    # style-src 'unsafe-inline' required for Tailwind runtime class injection in Next.js
    response.headers["Content-Security-Policy"] = (
        f"default-src 'self';"
        f" img-src 'self' data: blob:{extra_src};"
        f" script-src 'self';"
        f" style-src 'self' 'unsafe-inline';"
        f" font-src 'self' data:;"
        f" connect-src 'self'{extra_src};"
        f" frame-src 'none';"
        f" object-src 'none';"
        f" base-uri 'self';"
        f" form-action 'self';"
        f" frame-ancestors 'none';"
        f" upgrade-insecure-requests;"
    )
    # SECURITY: In production, always enforce HSTS regardless of request scheme
    # (handles reverse-proxy scenarios where request.url.scheme may not reflect actual TLS)
    if settings.ENV and settings.ENV.lower() == "production":
        response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload"
    elif request.url.scheme == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response
