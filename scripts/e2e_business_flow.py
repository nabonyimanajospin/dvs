"""Walks the whole business journey against a running DDVS, the way real people use it.

    python scripts/e2e_business_flow.py --admin-email admin@dvs.rw --admin-password '<super admin password>'

An institution applies -> the platform administrator is made to set up two-step sign-in, then approves it -> the
institution signs in, agrees to the terms and issues a certificate (a PDF) -> anyone verifies it by its ID and by the
file -> a tampered copy is caught -> the certificate is revoked and verification says so -> the audit trail recorded it.

It needs a database that has not been used for anything important (it creates an institution). Standard library only.
Exit status 0 means every step passed.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import secrets
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid


class Session:
    """A tiny browser: keeps cookies (even Secure ones, over plain http) and sends the CSRF header on writes."""

    def __init__(self, base: str):
        self.base = base.rstrip("/")
        self.cookies: dict[str, str] = {}
        self.timeout = 60

    def request(self, method: str, path: str, *, json_body=None, form=None, files=None, raw=None, headers=None):
        url = f"{self.base}{path}"
        data, hdrs = None, dict(headers or {})
        if json_body is not None:
            data, hdrs["Content-Type"] = json.dumps(json_body).encode(), "application/json"
        elif form is not None and not files:
            data, hdrs["Content-Type"] = urllib.parse.urlencode(form).encode(), "application/x-www-form-urlencoded"
        elif files is not None:
            boundary = "----e2e" + secrets.token_hex(8)
            parts = []
            for key, value in (form or {}).items():
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
            for key, (filename, content, ctype) in files.items():
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"; filename="{filename}"\r\nContent-Type: {ctype}\r\n\r\n'.encode() + content + b"\r\n")
            data = b"".join(parts) + f"--{boundary}--\r\n".encode()
            hdrs["Content-Type"] = f"multipart/form-data; boundary={boundary}"
        elif raw is not None:
            data = raw
        if self.cookies:
            hdrs["Cookie"] = "; ".join(f"{k}={v}" for k, v in self.cookies.items())
        if method != "GET" and "csrf_token" in self.cookies:
            hdrs["X-CSRF-Token"] = urllib.parse.unquote(self.cookies["csrf_token"])
        req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as response:
                status, body, rheaders = response.status, response.read(), response.headers
        except urllib.error.HTTPError as error:
            status, body, rheaders = error.code, error.read(), error.headers
        for cookie in rheaders.get_all("Set-Cookie") or []:
            name, _, rest = cookie.partition("=")
            value = rest.split(";", 1)[0]
            if "max-age=0" in cookie.lower() or value == "":
                self.cookies.pop(name.strip(), None)
            else:
                self.cookies[name.strip()] = value
        return status, body, rheaders

    def json(self, method, path, **kw):
        status, body, headers = self.request(method, path, **kw)
        try:
            return status, json.loads(body.decode("utf-8")), headers
        except ValueError:
            return status, {"raw": body[:200].decode("utf-8", "replace")}, headers


def totp(secret_b32: str, at: float | None = None) -> str:
    key = base64.b32decode(secret_b32.upper() + "=" * (-len(secret_b32) % 8))
    counter = int((at or time.time()) // 30)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    return f"{(struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"


def certificate_pdf(holder: str) -> bytes:
    """A small but real one-page certificate (it has text, so the blank-page guard accepts it)."""
    content = f"BT /F1 22 Tf 60 740 Td (Certificate of Completion) Tj ET BT /F1 14 Tf 60 690 Td (Awarded to {holder}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for index, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{index} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    return out + f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--backend", default="http://127.0.0.1:8000")
    parser.add_argument("--admin-email", required=True)
    parser.add_argument("--admin-password", required=True)
    args = parser.parse_args()
    api = args.backend.rstrip("/") + "/api/v1"

    failures: list[str] = []

    def check(name: str, passed: bool, detail: str = "") -> bool:
        print(f"[{'PASS' if passed else 'FAIL'}] {name}" + (f" - {detail}" if detail else ""))
        if not passed:
            failures.append(name)
        return passed

    def data(body):
        return (body.get("data") or {}) if isinstance(body, dict) else {}

    tag = uuid.uuid4().hex[:6]
    code, inst_email, inst_password = f"E{tag[:5].upper()}", f"registry-{tag}@example.org", f"Reg-{tag}-Strong#2026"
    holder = f"Aline Mukamana {tag}"

    # 1. An institution applies.
    public = Session(api)
    status, body, _ = public.json("POST", "/institutions/request", json_body={
        "name": f"E2E College {tag}", "code": code, "official_email": inst_email, "password": inst_password,
        "institution_type": "University", "registration_number": f"RN-{tag}", "accreditation_body": "Higher Education Council",
        "phone_number": "+250788000111", "physical_address": "KG 7 Ave, Kigali", "applicant_name": "Jean Registrar",
    })
    institution_id = data(body).get("id")
    if not check("an institution can apply", status == 200 and institution_id and data(body).get("status") == "pending", f"HTTP {status}"):
        return 1

    # 2. The platform administrator signs in. Two-step sign-in is required, so everything else is closed until it is set up.
    admin = Session(api)
    status, body, _ = admin.json("POST", "/auth/login", json_body={"email": args.admin_email, "password": args.admin_password})
    must_enroll = bool(data(body).get("user", {}).get("must_enroll_mfa"))
    if not check("the platform administrator can sign in", status == 200 and data(body).get("user", {}).get("role") == "super_admin", f"HTTP {status}"):
        return 1
    if must_enroll:
        status, _, _ = admin.json("GET", "/admin/stats")
        check("without two-step sign-in the administrator console is closed", status == 403, f"HTTP {status}")
        status, body, _ = admin.json("POST", "/auth/mfa/enroll", json_body={"current_password": args.admin_password})
        uri = data(body).get("provisioning_uri", "")
        secret = urllib.parse.parse_qs(urllib.parse.urlparse(uri).query).get("secret", [""])[0]
        codes = data(body).get("recovery_codes", [])
        check("two-step sign-in setup gives a secret and 10 recovery codes", status == 200 and bool(secret) and len(codes) == 10, f"HTTP {status}")
        status, body, _ = admin.json("POST", "/auth/mfa/confirm", json_body={"code": totp(secret)})
        check("the administrator turns two-step sign-in on", status == 200 and data(body).get("status") == "mfa_enabled", f"HTTP {status}")
    status, _, _ = admin.json("GET", "/admin/stats")
    check("the administrator console opens", status == 200, f"HTTP {status}")

    # 3. The administrator approves the application.
    status, body, _ = admin.json("POST", f"/admin/institutions/{institution_id}/approve", json_body={
        "reg_num_verified": True, "phone_independently_verified": True, "web_presence_verified": True,
        "email_domain_verified": True, "verification_notes": "checked in the end-to-end test",
    })
    if not check("the administrator approves the institution", status == 200 and data(body).get("status") == "approved", f"HTTP {status} {body.get('error')}"):
        return 1

    # 4. The institution signs in, agrees to the terms and issues a certificate.
    inst = Session(api)
    status, body, _ = inst.json("POST", "/auth/login", json_body={"email": inst_email, "password": inst_password})
    check("the institution administrator can sign in", status == 200 and data(body).get("user", {}).get("role") == "institution_admin", f"HTTP {status} {body.get('error')}")
    status, body, _ = inst.json("POST", "/institutions/agree-terms", json_body={"selected_tier": "starter"})
    check("the institution agrees to the terms", status == 200 and data(body).get("status") in {"agreed", "already_agreed"}, f"HTTP {status} {body.get('error')}")

    pdf = certificate_pdf(holder)
    status, body, _ = inst.json("POST", "/documents", form={
        "holder_name": holder, "document_type": "CRT", "department": "Technology", "issue_year": str(time.gmtime().tm_year),
        "holder_email": "holder@example.com",
    }, files={"source_file": ("certificate.pdf", pdf, "application/pdf")})
    document = data(body)
    document_id = document.get("public_document_id")
    if not check("the institution issues a certificate", status == 200 and bool(document_id), f"HTTP {status} {body.get('error')}"):
        return 1

    # 5. Anyone can verify it, by its ID and by the file.
    status, body, _ = public.json("GET", f"/verification/{urllib.parse.quote(document_id, safe='')}")
    check("verification by ID says it is genuine", status == 200 and data(body).get("status") == "VERIFIED", f"HTTP {status} status={data(body).get('status')}")
    check("a stranger sees neither the full name nor the PDF", data(body).get("details_locked") is True and holder not in json.dumps(body, ensure_ascii=False) and not data(body).get("stamped_pdf_url"), str(data(body).get("holder_name")))

    status, stamped, headers = inst.request("GET", f"/documents/{urllib.parse.quote(document_id, safe='')}/download")
    check("the stamped certificate (with its QR code) downloads as a PDF", status == 200 and stamped[:5] == b"%PDF-" and len(stamped) > len(pdf), f"HTTP {status} {len(stamped)} bytes")

    status, body, _ = public.json("POST", "/verification/verify-file", files={"file": ("stamped.pdf", stamped, "application/pdf")})
    check("verification by file recognises the official copy", status == 200 and data(body).get("status") == "VERIFIED" and data(body).get("public_document_id") == document_id,
          f"HTTP {status} status={data(body).get('status')}")

    status, body, _ = public.json("POST", "/verification/verify-file", files={"file": ("copy.pdf", stamped + b"\n% altered after issue\n", "application/pdf")})
    check("a copy altered after issue is caught", status == 200 and data(body).get("status") in {"TAMPERED", "NOT_FOUND"}, f"HTTP {status} status={data(body).get('status')}")

    # 6. Revoking it is visible to everyone straight away.
    status, body, _ = inst.json("POST", f"/documents/{urllib.parse.quote(document_id, safe='')}/revoke", form={"reason": "Issued in error (end-to-end test)"})
    check("the institution revokes the certificate", status == 200, f"HTTP {status} {body.get('error')}")
    status, body, _ = public.json("GET", f"/verification/{urllib.parse.quote(document_id, safe='')}")
    check("verification now says it was revoked", status == 200 and data(body).get("status") == "REVOKED", f"HTTP {status} status={data(body).get('status')}")

    # 7. The audit trail recorded what happened, and its chain still verifies.
    status, body, _ = admin.json("GET", "/admin/audit-logs?limit=100")
    items = data(body).get("items", [])
    actions = {item.get("action") for item in items}
    check("the audit trail recorded the approval, the issue and the revocation",
          status == 200 and "institution.approve" in actions and any(str(a).startswith("document.create") for a in actions) and any("revoke" in str(a) for a in actions),
          f"HTTP {status}; actions seen: {sorted(a for a in actions if a)[:12]}")
    status, body, _ = admin.json("GET", "/admin/audit-logs/verify-chain")
    chain = data(body)
    check("the audit chain verifies", status == 200 and chain.get("integrity_ok") is True, f"HTTP {status} {json.dumps(chain)[:150]}")

    print()
    if failures:
        print(f"{len(failures)} step(s) failed: " + "; ".join(failures))
        return 1
    print("The whole business journey works.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
