"""TEMPORARY (removed before merge): live dry run of the ATS boards from CI, where the APIs are
reachable. Prints per-board counts and size/overlap estimates as workflow annotations."""
import json, re, sys
from datetime import datetime, timezone
from agent import ats
from agent.http import FeedClient
from agent.main import merge_jobs, load_existing_jobs
from agent.normalize import valid_job, is_developer_role

now = datetime.now(timezone.utc)
per_board = {
    "Greenhouse": ats.greenhouse_jobs, "Lever": ats.lever_jobs, "Ashby": ats.ashby_jobs,
}
def norm(v): return re.sub(r"[^a-z0-9+#]+", " ", (v or "").lower()).strip()
existing = load_existing_jobs()
existing_keys = {(norm(j["company"]), norm(j["title"])) for j in existing}
existing_companies = {norm(j["company"]) for j in existing}
out = {"boards": {}, "totals": {}}
all_kept = []
with FeedClient() as client:
    for source, fn in per_board.items():
        kept_source = []
        for entry in ats.ATS_BOARDS[source]:
            row = {"received": 0, "remote": 0, "dev": 0, "fresh": 0}
            try:
                jobs = list(fn(client, entry["board"], entry["company"], now))
            except Exception as exc:
                row["error"] = f"{type(exc).__name__}: {str(exc)[:80]}"
                out["boards"][f"{source}/{entry['board']}"] = row
                continue
            row["received"] = len(jobs)
            remote = [j for j in jobs if valid_job(j) and j.get("remote") is True]
            dev = [j for j in remote if is_developer_role(j["title"], j.get("tags", []) + j.get("categories", []))]
            fresh = merge_jobs([], dev, now=now)
            row.update(remote=len(remote), dev=len(dev), fresh=len(fresh))
            row["dev_any_location"] = sum(is_developer_role(j["title"], j.get("categories", [])) for j in jobs)
            row["sample_locations"] = sorted({j["location"] for j in jobs if j.get("remote")})[:3]
            row["sample_nonremote"] = sorted({j["location"] for j in jobs if not j.get("remote")})[:3]
            out["boards"][f"{source}/{entry['board']}"] = row
            kept_source += fresh
        all_kept += kept_source
        size = sum(len(json.dumps(j, ensure_ascii=False)) for j in kept_source)
        dup = sum((norm(j["company"]), norm(j["title"])) in existing_keys for j in kept_source)
        out["totals"][source] = {"kept": len(kept_source), "bytes": size, "same_company_title_as_existing": dup,
                                 "salary": sum(bool(j.get("salary_min")) for j in kept_source),
                                 "companies_already_listed": sum(norm(j["company"]) in existing_companies for j in kept_source)}
out["totals"]["all"] = {"kept": len(all_kept), "bytes": sum(len(json.dumps(j, ensure_ascii=False)) for j in all_kept),
                        "existing_jobs": len(existing), "existing_bytes": sum(len(json.dumps(j, ensure_ascii=False)) for j in existing)}
text = json.dumps(out, separators=(",", ":"))
open("ats-dry-run.json", "w").write(json.dumps(out, indent=1))
for i in range(0, len(text), 3500):
    print(f"::notice title=ats-dry-run-{i // 3500:02d}::{text[i:i + 3500]}")
print(json.dumps(out["totals"], indent=1))
