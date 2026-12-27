"""Load test for public verification by document ID, over real HTTP.

Run it against staging (never against a server you do not own):

    python scripts/verify_load.py --base-url https://staging.example.org/api/v1 \\
        --ids-file ids.txt --concurrency 20 --duration 60

ids.txt holds one public document ID per line (registered documents, to measure the "found"
path). Without --ids-file random unknown IDs are used, which measures the "not found" path.

The budget comes from docs/guider.md G4: 95th percentile under 300 ms for public verification.
The script exits with status 1 when the budget or the error limit is missed, so it can gate a deploy.

Two things that make results meaningless if ignored:
  * Each client address is limited twice: by nginx (30 requests per second) and by the application (45 checks
    per minute). One load generator is one address, so raise both limits on staging only, or use many machines.
    Refused requests are counted separately, and a run with more than 5% of them fails.
  * A laptop or a one-core server measures the laptop. Use a staging box shaped like production.
"""
from __future__ import annotations

import argparse
import asyncio
import random
import statistics
import string
import sys
import time

import httpx

BUDGET_P95_MS = 300.0
MAX_ERROR_RATE = 0.01


def _percentile(sorted_values: list[float], pct: float) -> float:
    if not sorted_values:
        return float("nan")
    index = min(len(sorted_values) - 1, max(0, round(pct / 100 * len(sorted_values) + 0.5) - 1))
    return sorted_values[index]


def _random_id() -> str:
    return "LOAD-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=10))


async def _worker(client: httpx.AsyncClient, base_url: str, ids: list[str] | None,
                  stop_at: float, results: dict) -> None:
    while time.monotonic() < stop_at:
        doc_id = random.choice(ids) if ids else _random_id()
        started = time.monotonic()
        try:
            response = await client.get(f"{base_url}/verification/{doc_id}")
            elapsed_ms = (time.monotonic() - started) * 1000
            status = response.status_code
        except httpx.HTTPError:
            results["errors"] += 1
            continue
        results["total"] += 1
        # The application says "too many requests" with HTTP 200 and this word in the answer. Counting it as a check
        # would measure how fast people are refused.
        if status == 429 or '"RATE_LIMITED"' in response.text:
            results["rate_limited"] += 1
        elif status >= 500:
            results["errors"] += 1
        else:
            # 200 (found) and 404 (unknown id) are both valid answers from a healthy server.
            results["latencies"].append(elapsed_ms)


async def run(base_url: str, ids: list[str] | None, concurrency: int, duration: float) -> dict:
    results: dict = {"total": 0, "errors": 0, "rate_limited": 0, "latencies": []}
    stop_at = time.monotonic() + duration
    limits = httpx.Limits(max_connections=concurrency, max_keepalive_connections=concurrency)
    async with httpx.AsyncClient(timeout=10.0, limits=limits) as client:
        started = time.monotonic()
        await asyncio.gather(*(_worker(client, base_url, ids, stop_at, results) for _ in range(concurrency)))
        results["seconds"] = time.monotonic() - started
    return results


def report(results: dict) -> bool:
    lat = sorted(results["latencies"])
    error_rate = results["errors"] / max(1, results["total"] + results["errors"])
    print(f"requests: {results['total']}  in {results['seconds']:.1f}s  "
          f"({results['total'] / max(results['seconds'], 0.001):.1f}/s)")
    print(f"answered: {len(lat)}   rate-limited (429): {results['rate_limited']}   "
          f"server errors/timeouts: {results['errors']} ({error_rate:.2%})")
    if lat:
        print(f"latency ms  p50={_percentile(lat, 50):.0f}  p90={_percentile(lat, 90):.0f}  "
              f"p95={_percentile(lat, 95):.0f}  p99={_percentile(lat, 99):.0f}  "
              f"max={lat[-1]:.0f}  mean={statistics.fmean(lat):.0f}")
    ok = True
    if not lat:
        print("FAIL: no request was answered")
        return False
    if results["rate_limited"] > 0.05 * max(1, results["total"]):
        print("FAIL: too many answers came from the rate limit; this run does not measure real checks")
        ok = False
    p95 = _percentile(lat, 95)
    if p95 > BUDGET_P95_MS:
        print(f"FAIL: p95 {p95:.0f} ms is over the {BUDGET_P95_MS:.0f} ms budget")
        ok = False
    if error_rate > MAX_ERROR_RATE:
        print(f"FAIL: error rate {error_rate:.2%} is over {MAX_ERROR_RATE:.0%}")
        ok = False
    print("PASS" if ok else "RESULT: budget missed")
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", required=True, help="API root, for example https://staging.example.org/api/v1")
    parser.add_argument("--ids-file", help="file with one public document ID per line")
    parser.add_argument("--concurrency", type=int, default=20)
    parser.add_argument("--duration", type=float, default=30.0, help="seconds")
    args = parser.parse_args()

    ids = None
    if args.ids_file:
        with open(args.ids_file, encoding="utf-8") as handle:
            ids = [line.strip() for line in handle if line.strip()]
        if not ids:
            print("ids file is empty", file=sys.stderr)
            return 2
    results = asyncio.run(run(args.base_url.rstrip("/"), ids, args.concurrency, args.duration))
    return 0 if report(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
