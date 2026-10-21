"""Checks that the whole production stack (database, redis, storage, backend, frontend) really works together.

Run it after `docker compose ... up`:

    python scripts/stack_smoke_test.py --admin-email admin@dvs.rw --admin-password '<the super admin password>'

Standard library only, so it runs anywhere. Exit status 0 means every check passed; anything else prints which one failed.
Each check proves one thing that has gone wrong in real deployments (start-up crashes, missing migrations, the web
server unable to reach the API, secrets rejected at start-up).
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request


def call(url: str, *, method: str = "GET", body: dict | None = None, timeout: float = 30.0) -> tuple[int, dict | str]:
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json"} if data else {})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            status, raw = response.status, response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        status, raw = error.code, error.read().decode("utf-8", "replace")
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, raw


def wait_for(url: str, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            if call(url, timeout=5)[0] == 200:
                return True
        except (urllib.error.URLError, OSError, TimeoutError):
            pass
        time.sleep(3)
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--backend", default="http://127.0.0.1:8000")
    parser.add_argument("--frontend", default="http://127.0.0.1:3000")
    parser.add_argument("--admin-email", required=True)
    parser.add_argument("--admin-password", required=True)
    parser.add_argument("--wait", type=float, default=240.0, help="seconds to wait for the stack to come up")
    parser.add_argument("--production", action="store_true", help="also require redis to be configured and healthy (it is optional on a laptop)")
    args = parser.parse_args()

    failures: list[str] = []

    def check(name: str, passed: bool, detail: str = "") -> None:
        print(f"[{'PASS' if passed else 'FAIL'}] {name}" + (f" - {detail}" if detail else ""))
        if not passed:
            failures.append(name)

    if not wait_for(f"{args.backend}/health", args.wait):
        check("backend answers /health", False, f"no answer within {args.wait:.0f}s")
        return 1
    check("backend answers /health", True)
    if not wait_for(f"{args.frontend}/trust", 120):
        check("frontend serves a page", False, "no answer within 120s")
        return 1
    check("frontend serves a page", True)

    status, ready = call(f"{args.backend}/health/ready")
    checks = ready.get("checks", ready) if isinstance(ready, dict) else {}
    ready_ok = status == 200 and checks.get("database") == "ok" and checks.get("storage") == "ok"
    if args.production:
        ready_ok = ready_ok and checks.get("redis") == "ok" and checks.get("object_store") == "ok"
    check("database, storage" + (", redis and the object store" if args.production else "") + " report ready", ready_ok, json.dumps(checks)[:200])

    status, answer = call(f"{args.backend}/api/v1/verification/NOT-A-REAL-DOCUMENT-ID")
    reason = answer.get("data", {}).get("status") if isinstance(answer, dict) else None
    check("a lookup reaches the database and every migration is applied", status == 200 and reason == "NOT_FOUND", f"HTTP {status} {reason}")

    status, answer = call(f"{args.backend}/api/v1/verification/public/stats")
    check("public statistics load", status == 200 and isinstance(answer, dict) and answer.get("success") is True, f"HTTP {status}")

    status, answer = call(f"{args.backend}/api/v1/auth/login", method="POST", body={"email": args.admin_email, "password": args.admin_password})
    role = (answer.get("data") or {}).get("user", {}).get("role") if isinstance(answer, dict) else None
    check("the super admin can sign in (account was created at start-up)", status == 200 and role == "super_admin", f"HTTP {status} role={role}")

    status, answer = call(f"{args.backend}/api/v1/auth/login", method="POST", body={"email": args.admin_email, "password": "definitely-not-the-password"})
    check("a wrong password is refused", status == 401, f"HTTP {status}")

    status, _ = call(f"{args.frontend}/")
    check("the home page renders", status == 200, f"HTTP {status}")

    status, answer = call(f"{args.frontend}/api/v1/verification/public/stats")
    check(
        "the web server can reach the API (the pass-through used by browsers)",
        status == 200 and isinstance(answer, dict) and answer.get("success") is True,
        f"HTTP {status}",
    )

    print()
    if failures:
        print(f"{len(failures)} check(s) failed: " + "; ".join(failures))
        return 1
    print("All checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
