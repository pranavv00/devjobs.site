"""A malformed persisted row must never be dropped as if it were a bad feed row."""
import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from agent import lifecycle, main


class SnapshotIntegrityTests(unittest.TestCase):
    def test_bad_disk_state_stops_refresh_before_network_or_writes(self):
        now = datetime(2026, 12, 29, tzinfo=timezone.utc)
        listing = {"title": "Engineer", "company": "Example", "url": "https://example.com/job",
                   "posted_at": now.isoformat(), "source": "Example"}
        closed = lifecycle.tombstone(listing, "aged", "age_limit", now)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            jobs, history = root / "jobs.json", root / "closed.json"
            lifecycle.save_closed([closed], now, history)
            payload = json.loads(history.read_text())
            for rows, changes in [
                ([listing, None], {}),
                ([listing, {**listing, "url": ""}], {}),
                ([listing], {"count": 2}),
                ([listing], {"version": 2}),
                ([listing], {"jobs": [None]}),
                ([listing], {"jobs": [{**closed, "expires_at": "bad"}]}),
                ([listing], {"jobs": [{**closed, "reason": "unknown"}]}),
            ]:
                with self.subTest(changes=changes, count=len(rows)):
                    jobs.write_text(json.dumps(rows))
                    history.write_text(json.dumps({**payload, **changes}))
                    before = {p: p.read_bytes() for p in root.iterdir()}
                    with patch.object(main, "JOBS_FILE", jobs), patch.object(main, "scrape_all_jobs") as scrape:
                        with self.assertRaises(ValueError):
                            main.process_all_jobs(closed_file=history, state_dir=root, now=now)
                        scrape.assert_not_called()
                    self.assertEqual(before, {p: p.read_bytes() for p in root.iterdir()})
