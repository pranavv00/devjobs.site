"""Employer ATS boards (agent/ats.py). Fixtures follow the shapes of real public API responses
(Greenhouse /v1/boards/{board}/jobs?content=true, Lever /v0/postings/{board}?mode=json, Ashby
/posting-api/job-board/{board}?includeCompensation=true) as read on 2026-12-14, cut to the fields
the adapters use plus a few they must ignore."""
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

import httpx

from agent import ats
from agent.ats_boards import ATS_BOARDS
from agent.http import FeedClient
from agent.main import merge_jobs
from agent.scraper import scrape_all_jobs

NOW = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)
BOARDS = {
    "Greenhouse": [{"board": "acme", "company": "Acme"}],
    "Lever": [{"board": "acme", "company": "Acme"}],
    "Ashby": [{"board": "Acme", "company": "Acme"}],
}

GREENHOUSE = {"jobs": [
    {"id": 101, "title": "Senior Backend Engineer", "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/101",
     "location": {"name": "Remote, Canada; Remote, United States"}, "first_published": "2026-12-10T09:00:00-05:00",
     "updated_at": "2026-12-13T15:25:07-05:00", "company_name": "Acme Inc.",
     "content": "&lt;h2&gt;Requirements&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;Go&lt;/li&gt;&lt;/ul&gt;&lt;script&gt;x()&lt;/script&gt;",
     "departments": [{"id": 1, "name": "Engineering"}], "offices": [{"id": 2, "name": "Remote"}],
     "metadata": [{"name": "Quota Coverage Type", "value": "n/a"}]},
    # Hybrid and office jobs are not remote, whatever else the text says.
    {"id": 102, "title": "Frontend Engineer", "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/102",
     "location": {"name": "Hybrid - Remote/London"}, "first_published": "2026-12-10T09:00:00Z", "content": ""},
    {"id": 103, "title": "Software Engineer", "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/103",
     "location": {"name": "San Francisco, CA"}, "first_published": "2026-12-10T09:00:00Z", "content": ""},
    # Remote but not a developer role.
    {"id": 104, "title": "Account Executive", "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/104",
     "location": {"name": "Remote, US"}, "first_published": "2026-12-10T09:00:00Z", "content": ""},
    # No posting date: an edit date alone must not make it look fresh.
    {"id": 105, "title": "Platform Engineer", "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/105",
     "location": {"name": "Remote"}, "updated_at": "2026-12-13T15:25:07Z", "content": ""},
], "meta": {"total": 5}}

LEVER = [
    {"id": "6ed76ce8-4156-4b60-b120-403538bd66cd", "text": "Staff Software Engineer, Payments",
     "categories": {"commitment": "Full-time", "location": "Remote - US", "team": "Engineering",
                    "department": "R&D", "allLocations": ["Remote - US", "Remote - Canada"]},
     "createdAt": int(datetime(2026, 12, 9, tzinfo=timezone.utc).timestamp() * 1000), "workplaceType": "remote",
     "description": "<div>About the role</div>",
     "lists": [{"text": "Requirements", "content": "<li>Five years of Python</li>"}],
     "additional": "<div>Equal opportunity</div>",
     "salaryRange": {"currency": "USD", "interval": "per-year-salary", "min": 180000, "max": 220000},
     "hostedUrl": "https://jobs.lever.co/acme/6ed76ce8-4156-4b60-b120-403538bd66cd",
     "applyUrl": "https://jobs.lever.co/acme/6ed76ce8-4156-4b60-b120-403538bd66cd/apply"},
    {"id": "hybrid-1", "text": "Software Engineer", "categories": {"location": "Remote - US", "allLocations": ["Remote - US"]},
     "createdAt": 1797000000000, "workplaceType": "hybrid", "hostedUrl": "https://jobs.lever.co/acme/hybrid-1"},
    {"id": "unspecified-1", "text": "DevOps Engineer", "categories": {"location": "Remote, Europe"},
     "createdAt": 1797000000000, "workplaceType": "unspecified", "hostedUrl": "https://jobs.lever.co/acme/unspecified-1"},
]

ASHBY = {"jobs": [
    {"id": "7458d4e9-da2e-47bd-98cb-adfda43d42b2", "title": "Senior Full Stack Engineer", "department": "Engineering",
     "team": "Product Engineering", "employmentType": "FullTime", "location": "Remote - European Union",
     "publishedAt": "2026-12-11T14:29:08.532+00:00", "isListed": True, "isRemote": True, "workplaceType": "Remote",
     "jobUrl": "https://jobs.ashbyhq.com/Acme/7458d4e9-da2e-47bd-98cb-adfda43d42b2",
     "applyUrl": "https://jobs.ashbyhq.com/Acme/7458d4e9-da2e-47bd-98cb-adfda43d42b2/application",
     "descriptionHtml": "<p>Build things</p>", "shouldDisplayCompensationOnJobPostings": True,
     "compensation": {"summaryComponents": [
         {"compensationType": "Bonus", "interval": "1 YEAR", "currencyCode": "EUR", "minValue": None, "maxValue": None},
         {"compensationType": "Salary", "interval": "1 YEAR", "currencyCode": "EUR", "minValue": 150000, "maxValue": 250000}]}},
    # isRemote is also true for hybrid jobs: workplaceType decides.
    {"id": "hybrid", "title": "Backend Engineer", "location": "Berlin", "publishedAt": "2026-12-11T00:00:00Z",
     "isListed": True, "isRemote": True, "workplaceType": "Hybrid", "jobUrl": "https://jobs.ashbyhq.com/Acme/hybrid"},
    # Unlisted postings are meant for direct links only.
    {"id": "unlisted", "title": "Backend Engineer", "location": "Remote", "publishedAt": "2026-12-11T00:00:00Z",
     "isListed": False, "workplaceType": "Remote", "jobUrl": "https://jobs.ashbyhq.com/Acme/unlisted"},
    # Pay the employer chose not to show stays hidden.
    {"id": "hidden-pay", "title": "Data Engineer", "location": "Remote", "publishedAt": "2026-12-11T00:00:00Z",
     "isListed": True, "workplaceType": "Remote", "jobUrl": "https://jobs.ashbyhq.com/Acme/hidden-pay",
     "shouldDisplayCompensationOnJobPostings": False,
     "compensation": {"summaryComponents": [{"compensationType": "Salary", "interval": "1 YEAR", "currencyCode": "USD", "minValue": 1, "maxValue": 2}]}},
]}

RESPONSES = {
    "boards-api.greenhouse.io": GREENHOUSE,
    "api.lever.co": LEVER,
    "api.ashbyhq.com": ASHBY,
}


def fixture(request):
    return httpx.Response(200, json=RESPONSES[request.url.host])


def scrape(sources, handler=fixture, boards=BOARDS):
    report = {}
    with patch.dict(ats.ATS_BOARDS, boards, clear=True), \
            FeedClient(transport=httpx.MockTransport(handler), interval=0, sleep=lambda _: None) as client:
        jobs = scrape_all_jobs(sources=sources, client=client, now=NOW, report=report)
    return jobs, report


class GreenhouseTests(unittest.TestCase):
    def test_multiple_boards_keep_employer_names_and_remote_regions(self):
        regions = {"smartsheet": "-REMOTE, USA-", "gympass": "Brazil (Remote)"}
        boards = [entry for entry in ATS_BOARDS["Greenhouse"] if entry["board"] in regions]

        def handler(request):
            board = request.url.path.split("/")[-2]
            posting = {**GREENHOUSE["jobs"][0], "id": 201 if board == "gympass" else 202,
                       "absolute_url": f"https://job-boards.greenhouse.io/{board}/jobs/1",
                       "location": {"name": regions[board]}}
            return httpx.Response(200, json={"jobs": [posting]})

        jobs, report = scrape(["Greenhouse"], handler, {"Greenhouse": boards})
        self.assertEqual(report["Greenhouse"]["requests"], 2)
        kept = merge_jobs([], jobs, now=NOW)
        self.assertCountEqual([(job["company"], job["location"]) for job in kept],
                              [("Smartsheet", "-REMOTE, USA-"), ("Wellhub", "Brazil (Remote)")])
        self.assertTrue(all(job["allow_syndication"] is False for job in kept))

    def test_remote_developer_jobs_with_employer_fields(self):
        requests = []

        def handler(request):
            requests.append(request)
            return fixture(request)
        jobs, report = scrape(["Greenhouse"], handler)
        self.assertEqual(str(requests[0].url), "https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true")
        self.assertEqual(report["Greenhouse"]["status"], "ok")
        self.assertEqual([job["source_id"] for job in jobs], ["101", "105"])
        job = jobs[0]
        self.assertEqual(job["company"], "Acme")  # our spelling, not the API's "Acme Inc."
        self.assertEqual(job["url"], "https://job-boards.greenhouse.io/acme/jobs/101")
        self.assertEqual(job["location"], "Remote, Canada; Remote, United States")
        self.assertTrue(job["posted_at"].startswith("2026-12-10T14:00:00"))
        self.assertTrue(job["updated_at"].startswith("2026-12-13"))
        self.assertEqual(job["categories"], ["Engineering"])
        self.assertIn("<li>Go</li>", job["description"])  # unescaped, then sanitized
        self.assertNotIn("script", job["description"])
        self.assertEqual(job["sections"], {"requirements": ["Go"]})
        self.assertFalse(job["allow_syndication"])
        self.assertEqual(job["salary"], "")

    def test_listing_without_a_posting_date_is_not_kept(self):
        jobs, _ = scrape(["Greenhouse"])
        kept = merge_jobs([], jobs, now=NOW)
        self.assertEqual([job["source_id"] for job in kept], ["101"])
        self.assertNotIn("updated_at", jobs[1])


class LeverTests(unittest.TestCase):
    def test_remote_jobs_salary_sections_and_milliseconds(self):
        requests = []

        def handler(request):
            requests.append(request)
            return fixture(request)
        jobs, report = scrape(["Lever"], handler)
        self.assertEqual(str(requests[0].url), "https://api.lever.co/v0/postings/acme?mode=json")
        self.assertEqual(report["Lever"]["status"], "ok")
        self.assertEqual([job["source_id"] for job in jobs], ["6ed76ce8-4156-4b60-b120-403538bd66cd", "unspecified-1"])
        job = jobs[0]
        self.assertEqual(job["posted_at"], "2026-12-09T00:00:00+00:00")
        self.assertEqual(job["location"], "Remote - US; Remote - Canada")
        self.assertEqual(job["apply_url"], LEVER[0]["applyUrl"])
        self.assertEqual(job["employment_type"], "FULL_TIME")
        self.assertEqual(job["categories"], ["Engineering", "R&D"])
        self.assertEqual((job["salary_min"], job["salary_max"], job["salary_currency"], job["salary_period"]),
                         (180000.0, 220000.0, "USD", "YEAR"))
        self.assertEqual(job["sections"]["requirements"], ["Five years of Python"])
        self.assertIn("Equal opportunity", job["description"])
        self.assertFalse(job["allow_syndication"])

    def test_plain_text_fields_keep_ampersands(self):
        # Regression: read as HTML on Python 3.12.3, a trailing "&D" was dropped ("R&D" -> "RD").
        posting = {**LEVER[0], "text": "Software Engineer, R&D", "categories": {
            **LEVER[0]["categories"], "team": "Q&A", "allLocations": ["Remote - US & Canada"]}}
        jobs, _ = scrape(["Lever"], lambda request: httpx.Response(200, json=[posting]))
        self.assertEqual(jobs[0]["title"], "Software Engineer, R&D")
        self.assertEqual(jobs[0]["categories"], ["Q&A", "R&D"])
        self.assertEqual(jobs[0]["location"], "Remote - US & Canada")

    def test_salary_intervals(self):
        self.assertEqual(ats.lever_salary({"currency": "GBP", "interval": "per-hour-wage", "min": 40, "max": 60})["salary_period"], "HOUR")
        self.assertEqual(ats.lever_salary({"currency": "EUR", "interval": "per-month-salary", "min": 4000})["salary_period"], "MONTH")
        self.assertEqual(ats.lever_salary(None), {})


class AshbyTests(unittest.TestCase):
    def test_workplace_type_decides_and_unlisted_jobs_are_skipped(self):
        jobs, report = scrape(["Ashby"])
        self.assertEqual(report["Ashby"]["status"], "ok")
        self.assertEqual([job["source_id"] for job in jobs], ["7458d4e9-da2e-47bd-98cb-adfda43d42b2", "hidden-pay"])
        job = jobs[0]
        self.assertEqual(job["url"], ASHBY["jobs"][0]["jobUrl"])
        self.assertEqual(job["apply_url"], ASHBY["jobs"][0]["applyUrl"])
        self.assertEqual(job["employment_type"], "FULL_TIME")
        self.assertEqual(job["location"], "Remote - European Union")
        self.assertEqual((job["salary_min"], job["salary_max"], job["salary_currency"], job["salary_period"]),
                         (150000.0, 250000.0, "EUR", "YEAR"))
        self.assertEqual(jobs[1]["salary"], "")
        self.assertNotIn("salary_min", jobs[1])


class BoardTests(unittest.TestCase):
    def test_one_failing_board_does_not_stop_the_others_and_marks_the_run_partial(self):
        boards = {"Greenhouse": [{"board": "gone", "company": "Gone"}, {"board": "acme", "company": "Acme"}]}

        def handler(request):
            if "/gone/" in request.url.path:
                return httpx.Response(404, json={"status": 404, "error": "Job not found"})
            return fixture(request)
        jobs, report = scrape(["Greenhouse"], handler, boards)
        self.assertEqual(len(jobs), 2)
        self.assertEqual(report["Greenhouse"]["status"], "partial")
        self.assertIn("1 of 2 Greenhouse boards failed: gone", report["Greenhouse"]["error"])

    def test_malformed_response_fails_only_that_board(self):
        boards = {"Lever": [{"board": "broken", "company": "Broken"}, {"board": "acme", "company": "Acme"}]}

        def handler(request):
            return httpx.Response(200, json={"unexpected": True}) if "broken" in request.url.path else fixture(request)
        jobs, report = scrape(["Lever"], handler, boards)
        self.assertEqual(len(jobs), 2)
        self.assertEqual(report["Lever"]["status"], "partial")

    def test_every_board_failing_is_an_error(self):
        jobs, report = scrape(["Ashby"], lambda _: httpx.Response(500))
        self.assertEqual(jobs, [])
        self.assertEqual(report["Ashby"]["status"], "error")

    def test_board_identifiers_cannot_change_the_path(self):
        with self.assertRaises(ValueError):
            ats.board_url(ats.GREENHOUSE_URL, "../v1/other")
        self.assertEqual(ats.board_url(ats.ASHBY_URL, "Acme"), "https://api.ashbyhq.com/posting-api/job-board/Acme")

    def test_configured_boards_are_valid_and_unique(self):
        self.assertEqual(set(ATS_BOARDS), {"Greenhouse", "Lever", "Ashby"})
        for source, boards in ATS_BOARDS.items():
            names = [entry["board"].lower() for entry in boards]
            self.assertEqual(len(names), len(set(names)), source)
            for entry in boards:
                self.assertRegex(entry["board"], ats.BOARD_PATTERN.pattern)
                self.assertTrue(entry["company"].strip(), entry)

    def test_says_remote(self):
        for location in ("Remote", "Remote, US", "United States (Remote)", "Remote-friendly, EMEA",
                         "Home Based - EMEA", "Distributed", "Distributed; Remote US"):
            self.assertTrue(ats.says_remote(location), location)
        for location in ("", "Hybrid - Remote/London", "Remote or on-site, NYC", "New York", "In-office, Remote option",
                         "Distributed; Hybrid", "Home Based - APAC; Office Based - Beijing, China",
                         "Distributed Systems Lab, Austin"):
            self.assertFalse(ats.says_remote(location), location)


if __name__ == "__main__":
    unittest.main()
