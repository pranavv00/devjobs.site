"""We Work Remotely jobs whose feed says worldwide while the listing names a place. Nothing is written."""
import time
import unittest

from agent.main import merge_jobs
from agent.normalize import normalize_job, wwr_location
from agent.tests.test_sources import BASE, NOW

WORLDWIDE = "Anywhere in the World"


def description(line):
    return f"<p><strong>Headquarters:</strong> {line}</p><p>About the role</p>"


class WwrLocationTests(unittest.TestCase):
    def test_a_remote_place_replaces_the_feed_default(self):
        for line in ("Remote, US", "Germany (Remote)", "US-Remote", "Burlington, MA OR US Remote",
                     "New York, NY, or Remote within Canada or United States", "Remote, Poland; Remote, United Kingdom",
                     "United States | Remote", "-REMOTE, BULGARIA-", "Remote - Costa Rica", "Remote - EMEA",
                     "Türkiye, Remote", "USA - Denver, CO - Remote", "Remote - US: Select locations", "U.S. Remote",
                     "Remote, Northern Ireland"):
            self.assertEqual(wwr_location(WORLDWIDE, description(line)), line)
        # The other parts name offices, not places applicants may live.
        self.assertEqual(wwr_location(WORLDWIDE, description("Poland (Remote); Sliema, Malta")), "Poland (Remote)")
        self.assertEqual(wwr_location(WORLDWIDE, description("Seattle, WA, US; Remote, US; Austin, TX; Remote, US")),
                         "Remote, US")
        self.assertEqual(wwr_location(WORLDWIDE, description("Remote Canada | Remote Unites States")),
                         "Remote Canada | Remote United States")
        # The stored shape: line breaks around the tags and inside the text.
        stored = "\n<p>\n<strong>Headquarters:</strong> Remote,\n   US\n</p>\n<p>About the role</p>"
        self.assertEqual(wwr_location(WORLDWIDE, stored), "Remote, US")

    def test_everything_else_keeps_the_feed_value(self):
        for line in (
                # A remote part names no place the site reads; the job would vanish from every country filter.
                "Remote", "Remote roles", "Fully Remote", "100% Remote", "Remote only", "Remote job", "Maryland Remote",
                "AUS - Remote", "Remote (EST)", "Remote - California; San Francisco, California", "Remote; Remote, US",
                "Remote, Türkıye",
                # A state the site would misread as a country, or not read at all, however it is punctuated.
                "Remote - New Mexico", "Remote, New-Mexico", "Remote, New or Mexico", "Remote - Western Australia", "Remote - South, Australia",
                "Remote, Georgia, United States", "Remote - Jersey City, NJ, US", "Remote - Georgia; Remote - Canada",
                # No remote part, or more places than the line names.
                "Worldwide", "Austin, TX", "Remote; Berlin, Germany", "Remote, US; Worldwide", "Remote, International",
                "Remote, US / World wide", "Remote, US + Rest of World", "Remote (US, Canada, and more)",
                "Remote - US, UK, etc.", "Remote, US and 20+ other countries",
                # Remote work is one option beside an office, or not on offer.
                "London, UK or Remote", "London, UK and Remote", "Paris, France (or Remote)", "Paris, France or fully remote",
                "New York, US / Remote", "Remote or Berlin, Germany", "Remote, or London, UK", "Remote / Berlin, Germany",
                "Remote & Berlin, Germany", "Canada (Remote) or Mexico City, Mexico (Hybrid)", "Not remote",
                "Berlin, Germany (non-remote)", "Berlin, Germany (no remote)", "Remote-first",
                "Remote-Friendly | San Francisco, CA", "Remote (work from home)",
                # The place is excluded, preferred, or only sets working hours.
                "Remote, outside US", "Remote (not US)", "Remote, non-US", "Remote (except India)",
                "Remote, Europe (excl. UK)", "Remote (US preferred)", "Remote, mostly US", "Remote (UTC-5 to UTC+2)",
                "Remote - US time zones", "Remote (EU timezone)", "Remote, United States of America_Hours",
                "Remote (4h overlap with Europe)",
                # A part beside the remote one may be more countries, not an office.
                "United States; Remote - Canada", "Remote, Germany; Europe", "Remote, US; Canada, Mexico",
                # Prose, not a place.
                "Remote, US " + "about us " * 40):
            self.assertEqual(wwr_location(WORLDWIDE, description(line)), WORLDWIDE, line)
        self.assertEqual(wwr_location(WORLDWIDE, ""), WORLDWIDE)
        self.assertEqual(wwr_location(WORLDWIDE, "<p>Our team is in Remote, Oregon</p>"), WORLDWIDE)
        self.assertEqual(wwr_location("Europe Only", description("Remote, US")), "Europe Only")
        # A hand-posted listing: the line is the company's office and a URL line follows it.
        hand_posted = "<p><strong>Headquarters:</strong> Remote, US <br/><strong>URL:</strong> https://example.com</p>"
        self.assertEqual(wwr_location(WORLDWIDE, hand_posted), WORLDWIDE)

    def test_a_long_run_of_spaces_stays_fast(self):
        started = time.monotonic()
        self.assertEqual(wwr_location(WORLDWIDE, description(" " * 50_000 + "<b>x</b>")), WORLDWIDE)
        self.assertEqual(wwr_location(WORLDWIDE, description("Remote, US" + " " * 50_000 + "or " * 5_000)), WORLDWIDE)
        self.assertLess(time.monotonic() - started, 1)

    def test_only_this_source_changes_and_a_refresh_corrects_the_stored_listing(self):
        fields = {**BASE, "description": description("Seattle, WA, US; Remote, US"), "location": WORLDWIDE}
        self.assertEqual(normalize_job("Jobicy", **fields, now=NOW)["location"], WORLDWIDE)
        fresh = normalize_job("WeWorkRemotely", **fields, now=NOW)
        self.assertEqual(fresh["location"], "Remote, US")
        # merge_jobs keeps the newly fetched location over the one stored before this rule existed.
        stored = {**fresh, "location": WORLDWIDE}
        self.assertEqual([job["location"] for job in merge_jobs([stored], [fresh], now=NOW)], ["Remote, US"])


if __name__ == "__main__":
    unittest.main()
