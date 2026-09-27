"""
Fetch GitHub Actions Workflow Status & Job Failures.

Usage:
  python scripts/fetch_jobs.py
  GITHUB_REPOSITORY=owner/repo python scripts/fetch_jobs.py

Description:
  Queries the GitHub REST API for recent workflow runs in the repository,
  displaying the run status, individual jobs, and any failing step details.
  Enforces strict SSL/TLS certificate verification.
"""

import os
import urllib.request
import json
import ssl

ctx = ssl.create_default_context()
repo = os.getenv("GITHUB_REPOSITORY", "nabonyimanajospin/dvs")

try:
    url = f"https://api.github.com/repos/{repo}/actions/runs?per_page=1"
    req = urllib.request.Request(url, headers={"User-Agent": "DDVS-CI-Checker/1.0"})
    with urllib.request.urlopen(req, context=ctx) as r:
        data = json.loads(r.read())
        if not data.get("workflow_runs"):
            print("No workflow runs found.")
        else:
            run = data["workflow_runs"][0]
            print(f"Run ID: {run['id']}, Status: {run['status']}, Conclusion: {run['conclusion']}")
            
            jobs_url = run["jobs_url"]
            req2 = urllib.request.Request(jobs_url, headers={"User-Agent": "DDVS-CI-Checker/1.0"})
            with urllib.request.urlopen(req2, context=ctx) as r2:
                jobs_data = json.loads(r2.read())
                for job in jobs_data.get("jobs", []):
                    print(f"Job: {job['name']}, Conclusion: {job['conclusion']}")
                    if job.get("conclusion") == "failure":
                        for step in job.get("steps", []):
                            if step.get("conclusion") == "failure":
                                print(f"  Failed step: {step['name']}")
except Exception as e:
    print(f"Error checking workflow status: {e}")
