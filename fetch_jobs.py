import urllib.request
import json
import ssl

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

try:
    req = urllib.request.Request("https://api.github.com/repos/nabonyimanajospin/dvs/actions/runs?per_page=1", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, context=ctx) as r:
        data = json.loads(r.read())
        run_id = data["workflow_runs"][0]["id"]
        print(f"Run ID: {run_id}, Status: {data['workflow_runs'][0]['status']}, Conclusion: {data['workflow_runs'][0]['conclusion']}")
        
        jobs_url = data["workflow_runs"][0]["jobs_url"]
        req2 = urllib.request.Request(jobs_url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req2, context=ctx) as r2:
            jobs_data = json.loads(r2.read())
            for job in jobs_data["jobs"]:
                print(f"Job: {job['name']}, Conclusion: {job['conclusion']}")
                if job['conclusion'] == 'failure':
                    for step in job['steps']:
                        if step['conclusion'] == 'failure':
                            print(f"  Failed step: {step['name']}")
except Exception as e:
    print(f"Error: {e}")
