"""List caps, Himalayas eligibility and RemoteOK text repair. Fixtures only; nothing is written."""
import unittest

import httpx

from agent.http import FeedClient
from agent.normalize import applicant_countries, normalize_job, repair_mojibake, strings
from agent.scraper import HIMALAYAS_WORLDWIDE, himalayas_locations, scrape_all_jobs
from agent.tests.test_sources import BASE, DESCRIPTION, HIMALAYAS, NOW, POSTED

# 45 ISO codes: longer than the old 40-entry cap.
CODES = ("AL AD AT BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT MD MC ME NL MK NO "
         "PL PT RO SM RS SK SI ES SE CH UA GB VA BY TR").split()


def scrape(source, items):
    def handler(request):
        payload = {"jobs": items, "nextCursor": None} if source == "Himalayas" else [{"legal": "notice"}, *items]
        return httpx.Response(200, json=payload)
    with FeedClient(transport=httpx.MockTransport(handler), interval=0, sleep=lambda _: None) as client:
        return scrape_all_jobs(sources=[source], client=client, now=NOW, report={})


class ListCapTests(unittest.TestCase):
    def test_tags_keep_the_cap_but_location_lists_do_not(self):
        many = [f"tag{i}" for i in range(60)]
        self.assertEqual(len(strings(many)), 40)
        self.assertEqual(len(normalize_job("X", **BASE, tags=many, now=NOW)["tags"]), 40)
        self.assertEqual(len(strings(many, limit=None)), 60)
        self.assertEqual(applicant_countries(", ".join(CODES)), CODES)

    def test_new_records_say_their_location_is_complete(self):
        self.assertIs(normalize_job("X", **BASE, now=NOW)["location_complete"], True)


class HimalayasLocationTests(unittest.TestCase):
    def test_only_an_explicit_empty_list_means_worldwide(self):
        self.assertEqual(himalayas_locations([]), (HIMALAYAS_WORLDWIDE, []))
        for missing_or_malformed in (None, "Canada", {"country": "Canada"}, [None], ["Canada", 5], [""], 0):
            self.assertEqual(himalayas_locations(missing_or_malformed), ("", []), missing_or_malformed)
        self.assertEqual(himalayas_locations(["Canada", "Canada"]), ("Canada", ["Canada"]))

    def test_feed_records(self):
        without_field = {key: value for key, value in HIMALAYAS.items() if key != "locationRestrictions"}
        items = [
            {**HIMALAYAS, "guid": "https://himalayas.app/companies/example/jobs/a", "locationRestrictions": []},
            {**without_field, "guid": "https://himalayas.app/companies/example/jobs/b"},
            {**HIMALAYAS, "guid": "https://himalayas.app/companies/example/jobs/c", "locationRestrictions": CODES},
        ]
        worldwide, unknown, listed = scrape("Himalayas", items)
        self.assertEqual((worldwide["location"], worldwide["applicant_countries"]), (HIMALAYAS_WORLDWIDE, []))
        self.assertEqual((unknown["location"], unknown["applicant_countries"]), ("", []))
        self.assertEqual(listed["location"], ", ".join(CODES))
        self.assertEqual(listed["applicant_countries"], CODES)


class MojibakeTests(unittest.TestCase):
    def test_repairs_text_that_round_trips(self):
        cases = {
            "Engineering Manager â\u0080\u0093 Backend": "Engineering Manager – Backend",  # Latin-1
            "Å\u008cURA": "ŌURA",
            "Weâ\u0080\u0099re hiringÂ now": "We’re hiring now",
            "CafÃ© â€“ cafÃ©": "Café – café",  # Windows-1252
        }
        for broken, fixed in cases.items():
            self.assertEqual(repair_mojibake(broken), fixed)

    def test_leaves_everything_else_alone(self):
        for value in ("Café – naïve résumé", "São Paulo", "SÃO PAULO", "Âge", "北京 engineer", "", None, 7,
                      # Mixed: one broken sequence next to a genuine curly quote cannot round-trip.
                      "Weâ\u0080\u0099re ’genuine’"):
            self.assertEqual(repair_mojibake(value), value)

    def test_remoteok_feed_is_repaired_before_normalization(self):
        item = {"id": 9, "position": "DevOps Engineer â\u0080\u0093 Platform", "company": "Å\u008cURA",
                "url": "https://remoteok.com/9", "description": DESCRIPTION + "<p>Weâ\u0080\u0099re remote</p>",
                "date": POSTED, "tags": ["devops", "cafÃ©"], "location": "ZÃ¼rich"}
        [job] = scrape("RemoteOK", [item])
        self.assertEqual(job["title"], "DevOps Engineer – Platform")
        self.assertEqual(job["company"], "ŌURA")
        self.assertIn("We’re remote", job["description"])
        self.assertEqual(job["tags"], ["devops", "café"])
        self.assertEqual(job["location"], "Zürich")


if __name__ == "__main__":
    unittest.main()
