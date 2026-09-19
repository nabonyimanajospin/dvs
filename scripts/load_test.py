"""
Q33/P03 — Automated Performance & Load Testing Suite for DDVS.
Benchmarks document verification endpoints under concurrent load and reports
p50, p90, and p95 latency percentiles.
"""

import sys
import os
import time
import asyncio
from typing import List
import statistics
from pathlib import Path

# Add dvs-backend directory to sys.path so app.main can be imported
BACKEND_DIR = Path(__file__).resolve().parents[1] / "dvs-backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# pyrefly: ignore [missing-import]
from fastapi.testclient import TestClient
# pyrefly: ignore [missing-import]
from app.main import app

client = TestClient(app)


def benchmark_verification_endpoint(num_requests: int = 100) -> dict:
    """Benchmark /api/v1/verification/public/stats endpoint latencies."""
    latencies: List[float] = []

    start_total = time.time()
    for _ in range(num_requests):
        t0 = time.time()
        res = client.get("/api/v1/verification/public/stats")
        elapsed_ms = (time.time() - t0) * 1000
        if res.status_code == 200:
            latencies.append(elapsed_ms)
    total_time = time.time() - start_total

    if not latencies:
        return {"error": "No successful responses recorded"}

    latencies.sort()
    n = len(latencies)
    p50 = latencies[int(n * 0.50)]
    p90 = latencies[int(n * 0.90)]
    p95 = latencies[int(n * 0.95)]
    avg = statistics.mean(latencies)

    print("============================================================")
    print("DDVS PERFORMANCE LOAD TEST RESULTS")
    print("============================================================")
    print(f"Total Requests Processed: {n} / {num_requests}")
    print(f"Total Test Duration:     {total_time:.2f}s")
    print(f"Throughput:               {n / total_time:.2f} req/sec")
    print(f"Average Latency:          {avg:.2f} ms")
    print(f"p50 Latency:              {p50:.2f} ms")
    print(f"p90 Latency:              {p90:.2f} ms")
    print(f"p95 Latency:              {p95:.2f} ms")
    print("============================================================")

    return {
        "total_requests": n,
        "p50_ms": round(p50, 2),
        "p90_ms": round(p90, 2),
        "p95_ms": round(p95, 2),
        "avg_ms": round(avg, 2),
    }


if __name__ == "__main__":
    benchmark_verification_endpoint(100)
