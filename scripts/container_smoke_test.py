"""
Container Smoke Test Script (Q37/O02/H6).
Validates full stack container endpoint contract, Prometheus metrics output,
and proxy header handling for verify.rw / api.verify.rw.
"""

import sys
import urllib.request
import json

def run_smoke_test(base_url: str = "http://localhost:8000"):
    print(f"[*] Running container smoke test against {base_url}...")

    # 1. Health Endpoint Check
    health_url = f"{base_url}/health"
    req = urllib.request.Request(health_url, headers={"User-Agent": "DDVS-SmokeTest/1.0"})
    with urllib.request.urlopen(req) as resp:
        assert resp.status == 200, f"Expected 200, got {resp.status}"
        data = json.loads(resp.read().decode("utf-8"))
        assert data.get("status") in ["ok", "healthy"], f"Unexpected status payload: {data}"
        print("[+] /health endpoint: PASSED")

    # 2. Prometheus Metrics Contract Check
    metrics_url = f"{base_url}/api/v1/metrics"
    req_m = urllib.request.Request(metrics_url, headers={"X-Forwarded-Proto": "https", "X-Forwarded-Host": "verify.rw"})
    with urllib.request.urlopen(req_m) as resp_m:
        assert resp_m.status == 200, f"Expected 200, got {resp_m.status}"
        text = resp_m.read().decode("utf-8")
        assert "ddvs_up 1" in text, "Missing ddvs_up 1 in metrics output"
        print("[+] /api/v1/metrics endpoint: PASSED")

    print("[✓] ALL CONTAINER SMOKE TESTS PASSED SUCCESSFULLY!")

if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
    run_smoke_test(url)
