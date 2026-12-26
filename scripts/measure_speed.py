"""Times two things people wait for: signing in, and issuing a batch of certificates. Real HTTP, one person at a time.

Run it against staging or a test copy only, because it ISSUES documents:

    python scripts/measure_speed.py --backend https://staging.example.org --email <staff email> --password <password> \\
        --batch 100 --yes-issue-test-documents

The account must be an institution administrator without two-step sign-in. For checking a document by its number under load,
use scripts/verify_load.py. Always write down the machine: numbers from a laptop say nothing about a server.
"""
from __future__ import annotations

import argparse
import io
import statistics
import sys
import time
import uuid
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from e2e_business_flow import Session, certificate_pdf

API = "/api/v1"
FIRST = ("Aline", "Bosco", "Chantal", "Didier", "Esperance", "Fabrice", "Grace", "Honore", "Immaculee", "Janvier")
LAST = ("Abayisenga", "Bizimana", "Cyuzuzo", "Dusabe", "Gasana", "Habimana", "Iradukunda", "Kamanzi", "Mugisha", "Nshuti")


def must(status: int, body: dict, what: str) -> dict:
    if status >= 300 or not body.get("success", True):
        raise SystemExit(f"FAIL: {what}: HTTP {status}: {str(body)[:300]}")
    return body.get("data") or {}


def sign_in(backend: str, email: str, password: str) -> tuple[Session, float]:
    session = Session(backend)
    session.timeout = 300
    started = time.perf_counter()
    status, body, _ = session.json("POST", f"{API}/auth/login", json_body={"email": email, "password": password})
    took = time.perf_counter() - started
    if must(status, body, "sign in").get("mfa_required"):
        raise SystemExit("FAIL: this account needs a code; use a test account without two-step sign-in")
    return session, took


def issue_batch(session: Session, count: int) -> dict[str, float]:
    run = uuid.uuid4().hex[:6].upper()
    # Names must be clearly different: the matcher rightly refuses people it cannot tell apart.
    people = [(f"{FIRST[index % len(FIRST)]} {LAST[index // len(FIRST) % len(LAST)]}", f"{run}{index:04d}") for index in range(count)]
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, number in people:
            archive.writestr(f"{number}.pdf", certificate_pdf(f"{name}, number {number}"))
    rows = "full_name,student_number\n" + "".join(f"{name},{number}\n" for name, number in people)

    status, body, _ = session.json("POST", f"{API}/batches", json_body={
        "name": f"Speed test {run}", "default_document_type": "CRT", "default_department": "Speed test",
        "default_issue_year": time.gmtime().tm_year, "notify_holders": False})
    batch = must(status, body, "create batch")["id"]
    status, body, _ = session.json("POST", f"{API}/batches/{batch}/recipients", files={"file": ("people.csv", rows.encode(), "text/csv")})
    must(status, body, "upload the list")

    times: dict[str, float] = {}
    started = time.perf_counter()
    status, body, _ = session.json("POST", f"{API}/batches/{batch}/files", files={"files": ("certificates.zip", packed.getvalue(), "application/zip")})
    must(status, body, "upload the files")
    while True:
        status, body, _ = session.json("GET", f"{API}/batches/{batch}")
        state = must(status, body, "read the batch")
        if state["analysis_error"]:
            raise SystemExit(f"FAIL: {state['analysis_error']}")
        if state["status"] not in ("draft", "analyzing", "analysing", "processing"):
            break
        if time.perf_counter() - started > 300:
            raise SystemExit(f"FAIL: matching did not finish in 5 minutes (status {state['status']})")
        time.sleep(0.25)
    times["upload, read and match"] = time.perf_counter() - started

    started = time.perf_counter()
    status, body, _ = session.json("POST", f"{API}/batches/{batch}/register", json_body={"terms_agreed": True})
    result = must(status, body, "issue the documents")
    times["sign, stamp and issue"] = time.perf_counter() - started

    if result["registered_count"] != count:
        raise SystemExit(f"FAIL: {result['registered_count']} of {count} documents were issued: {str(result.get('failed'))[:400]}")
    return times


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--backend", required=True, help="for example http://127.0.0.1:8000")
    parser.add_argument("--email", required=True)
    parser.add_argument("--password", required=True)
    parser.add_argument("--logins", type=int, default=15)
    parser.add_argument("--batch", type=int, default=0, help="also issue this many test documents")
    parser.add_argument("--yes-issue-test-documents", action="store_true")
    args = parser.parse_args()
    if args.batch > len(FIRST) * len(LAST):
        parser.error(f"--batch can be at most {len(FIRST) * len(LAST)}")

    sign_in(args.backend, args.email, args.password)  # the first one warms up connections and is not counted
    took = []
    for _ in range(args.logins):
        session, seconds = sign_in(args.backend, args.email, args.password)
        took.append(seconds * 1000)
    took.sort()
    print(f"sign in, {len(took)} times: median {statistics.median(took):.0f} ms, slowest {took[-1]:.0f} ms")

    if args.batch:
        if not args.yes_issue_test_documents:
            raise SystemExit("The batch creates real records. Add --yes-issue-test-documents if this is a test system.")
        for what, seconds in issue_batch(session, args.batch).items():
            print(f"{args.batch} documents, {what}: {seconds:.1f} s ({seconds / args.batch * 1000:.0f} ms each)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
