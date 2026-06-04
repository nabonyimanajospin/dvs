from fastapi import Request


async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"

    # Build CSP dynamically so it works in both dev (localhost) and production
    from app.core.config import settings
    api_origin = settings.VERIFY_BASE_URL.rsplit("/verify", 1)[0] if "/verify" in settings.VERIFY_BASE_URL else ""
    extra_src = f" {api_origin}" if api_origin and "localhost" not in api_origin else " http://localhost:8000 http://127.0.0.1:8000"
    response.headers["Content-Security-Policy"] = (
        f"default-src 'self';"
        f" img-src 'self' data:{extra_src};"
        f" style-src 'self' 'unsafe-inline';"
        f" script-src 'self';"
        f" connect-src 'self'{extra_src}"
    )
    if request.url.scheme == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response
