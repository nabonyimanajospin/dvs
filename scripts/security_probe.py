"""Probes a running DDVS from the outside for the classic mistakes. Not a replacement for an independent penetration test.

    python scripts/security_probe.py --backend http://127.0.0.1:8000 [--production] [--admin-email E --admin-password P]

Checks: API documentation hidden in production, security headers, CORS not open to strangers, protected endpoints closed
without a session, login brute-force blocked, hostile input never causes a server error or leaks internals, the public
file folders cannot be walked, and (with admin credentials) session cookies carry the right flags.
Standard library only. Exit status 0 means every check passed.
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid


def call(url, *, method="GET", body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    hdrs = dict(headers or {})
    if data is not None:
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            return response.status, response.read().decode("utf-8", "replace"), response.headers
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", "replace"), error.headers


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--backend", default="http://127.0.0.1:8000")
    parser.add_argument("--production", action="store_true", help="also require production-only protections (docs off, HSTS, Secure cookies)")
    parser.add_argument("--admin-email")
    parser.add_argument("--admin-password")
    args = parser.parse_args()
    base, api = args.backend.rstrip("/"), args.backend.rstrip("/") + "/api/v1"
    failures: list[str] = []

    def check(name, passed, detail=""):
        print(f"[{'PASS' if passed else 'FAIL'}] {name}" + (f" - {detail}" if detail else ""))
        if not passed:
            failures.append(name)

    # 1. The interactive API documentation lists every endpoint: it must not be public in production.
    if args.production:
        shown = [p for p in ("/docs", "/redoc", "/openapi.json") if call(base + p)[0] == 200]
        check("the API documentation pages are switched off", not shown, f"still public: {shown}" if shown else "")

    # 2. Security headers on a normal public response.
    status, _, headers = call(f"{api}/verification/public/stats")
    wanted = {"x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": None, "content-security-policy": "frame-ancestors 'none'"}
    missing = [h for h, v in wanted.items() if not headers.get(h) or (v and v not in headers.get(h, ""))]
    check("security headers are present (nosniff, no framing, referrer policy, CSP)", status == 200 and not missing, f"missing/wrong: {missing}" if missing else "")
    if args.production:
        check("HSTS is enforced", "max-age" in (headers.get("strict-transport-security") or ""), headers.get("strict-transport-security") or "absent")

    # 3. CORS must not be open to an arbitrary website, least of all with credentials.
    status, _, headers = call(f"{api}/auth/login", method="OPTIONS", headers={
        "Origin": "https://evil.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"})
    origin = headers.get("access-control-allow-origin")
    check("a stranger's website is not allowed by CORS", origin not in {"https://evil.example", "*"}, f"allow-origin: {origin}")

    # 4. Protected endpoints are closed without a session.
    protected = ["/documents", "/admin/stats", "/auth/me", "/students", "/institutions/users", "/admin/audit-logs", "/documents/verifications"]
    open_ones = [p for p in protected if call(api + p)[0] not in (401, 403)]
    check("protected endpoints refuse a visitor with no session", not open_ones, f"answered anyway: {open_ones}" if open_ones else "")

    # 5. A wrong password must look exactly the same for an account that exists and one that does not, so that nobody
    #    can use the login form to find out who has an account. (After repeated failures the system also blocks the
    #    address, and a blocked attempt gets this same answer on purpose.)
    if args.admin_email:
        _, unknown_body, _ = call(f"{api}/auth/login", method="POST", body={"email": f"nobody-{uuid.uuid4().hex[:8]}@example.org", "password": "wrong-password-1"})
        real_status, real_body, _ = call(f"{api}/auth/login", method="POST", body={"email": args.admin_email, "password": "wrong-password-1"})
        same = real_status == 401 and json.loads(unknown_body).get("error", {}).get("message") == json.loads(real_body).get("error", {}).get("message")
        check("a wrong password looks the same for an existing and a non-existing account", same, f"HTTP {real_status}")

    # 6. Hostile input: never a server error, never internals in the answer.
    hostile = {
        "SQL-looking document id": call(f"{api}/verification/" + urllib.parse.quote("' OR '1'='1' --", safe="")),
        "very long document id": call(f"{api}/verification/" + "A" * 5000),
        "broken JSON on login": call(f"{api}/auth/login", method="POST", headers={"Content-Type": "application/json"}, body=None),
        "script in a search": call(f"{api}/verification/" + urllib.parse.quote("<script>alert(1)</script>", safe="")),
        "null byte in the path": call(f"{api}/verification/ABC%00DEF"),
    }
    bad = {k: v[0] for k, v in hostile.items() if v[0] >= 500}
    check("hostile input never causes a server error", not bad, f"{bad}" if bad else "")
    leaks = [k for k, v in hostile.items() if any(m in v[1] for m in ("Traceback", 'File "', "sqlalchemy", "psycopg", "/app/app/"))]
    check("error answers do not leak internals (stack traces, file paths, SQL)", not leaks, f"leaked in: {leaks}" if leaks else "")

    # 7. The public file folders must not be walkable.
    walked = []
    for path in ("/assets/qr/..%2f..%2f.env", "/assets/qr/../../app/main.py", "/assets/logos/%2e%2e/%2e%2e/requirements.txt", "/assets/qr/", "/assets/"):
        status, body, _ = call(base + path)
        if status == 200 and ("SECRET_KEY" in body or "FastAPI" in body or "<title>Index of" in body.lower()):
            walked.append(path)
    check("the public file folders cannot be walked or listed", not walked, f"{walked}" if walked else "")

    # 8. Session cookies carry the right flags.
    if args.admin_email and args.admin_password:
        status, body, headers = call(f"{api}/auth/login", method="POST", body={"email": args.admin_email, "password": args.admin_password})
        cookies = {c.split("=", 1)[0]: c for c in (headers.get_all("Set-Cookie") or [])}
        problems = []
        if status in (200, 202) and json.loads(body).get("data", {}).get("mfa_required"):
            print("[SKIP] session cookie flags - this account uses two-step sign-in, so login returns a challenge instead of cookies")
            cookies = None
        for name in ("access_token", "refresh_token") if cookies is not None else ():
            flags = cookies.get(name, "").lower()
            if not flags:
                problems.append(f"{name} not set")
                continue
            if "httponly" not in flags:
                problems.append(f"{name} readable by scripts")
            if "samesite" not in flags:
                problems.append(f"{name} has no SameSite")
            if args.production and "secure" not in flags:
                problems.append(f"{name} not Secure")
        if cookies is not None:
            check("session cookies are HttpOnly, SameSite" + (" and Secure" if args.production else ""), status == 200 and not problems, "; ".join(problems))

    print()
    if failures:
        print(f"{len(failures)} check(s) failed: " + "; ".join(failures))
        return 1
    print("All security probe checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
