"""TEMPORARY (removed before merge): prints the second dry run's numbers as annotations."""
import json
from pathlib import Path


def load(name):
    path = Path(name)
    try:
        return json.loads(path.read_text()) if path.exists() else None
    except ValueError:
        return {"unreadable": path.read_text()[:500]}


report = load("ats-report.json") or {}
quality = load("listing-quality.json") or {}
seo = load("seo-audit.json") or {}
out = {
    "before": load("before.json"),
    "after": load("after.json"),
    "build": [load("build-before.json"), load("build-after.json")],
    "seoExit": load("seo-exit.json"),
    "seoSummary": {k: v for k, v in seo.items() if not isinstance(v, (list, dict))} if isinstance(seo, dict) else None,
    "seoErrors": (seo.get("errors") or [])[:10] if isinstance(seo, dict) else None,
    "sources": {k: {kk: vv for kk, vv in v.items() if kk in ("status", "records", "requests", "error", "errors", "incoming")}
                for k, v in (report.get("sources") or {}).items()} if isinstance(report.get("sources"), dict) else report.get("sources"),
    "reportKeys": list(report)[:30],
    "quality": {k: v for k, v in quality.items() if k != "invalid" or len(v) < 20} if isinstance(quality, dict) else None,
}
text = json.dumps(out, separators=(",", ":"))
for i in range(0, len(text), 3500):
    print(f"::notice title=ats-final-{i // 3500:02d}::{text[i:i + 3500]}")
print(json.dumps(out, indent=1)[:20000])
