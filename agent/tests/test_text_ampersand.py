"""text() keeps an "&" that is followed by exactly one letter at the end of a value ("VP of R&D").

Regression tests for a parser quirk: on some Python versions (3.12.3 is one, and the refresh
workflow runs 3.12) html.parser read a trailing "&D" as an unfinished entity and dropped the "&".
On a version without the quirk these tests pass with or without the fix, so run them on 3.12.3 to
see them fail on the old code. Fixtures only; nothing is fetched or written.
"""
import unittest

from agent.ats import plain
from agent.normalize import normalize_job, strings, text
from agent.tests.test_sources import BASE, NOW


class TrailingAmpersandTests(unittest.TestCase):
    def test_an_ampersand_before_the_last_word_is_kept(self):
        for value in ("VP of R&D", "AT&T", "R&D", "Q&A", "A&B&C", "Dynamics 365 F&O", "<b>Security</b> R&D"):
            self.assertEqual(text(value), value.replace("<b>", "").replace("</b>", ""), value)

    def test_tags_and_categories_keep_it_too(self):
        # "Q&A" read as "QA" would also pass the developer filter as a testing category.
        self.assertEqual(strings(["R&D", "Q&A", "G&A"]), ["R&D", "Q&A", "G&A"])

    def test_a_stored_job_keeps_it_in_title_company_location_and_categories(self):
        job = normalize_job("X", **{**BASE, "title": "VP of R&D", "company": "AT&T"},
                            location="Canada&US, M&A", categories=["R&D"], tags=["D&I"], now=NOW)
        self.assertEqual((job["title"], job["company"], job["location"], job["categories"], job["tags"]),
                         ("VP of R&D", "AT&T", "Canada&US, M&A", ["R&D"], ["D&I"]))

    def test_values_without_the_quirk_read_as_before(self):
        cases = {
            "Tom & Jerry": "Tom & Jerry", "Fish &amp; Chips": "Fish & Chips", "R&amp;D": "R&D",
            "&lt;tag&gt;": "<tag>", "  padded  ": "padded", "<p>One</p><p>Two</p>": "One Two",
            "a < b": "a < b", "foo&": "foo&", "&": "&", "": "",
            # Only "&" plus exactly ONE final letter is rewritten. Longer endings are left to the
            # parser as before (these read the same on every Python version).
            "US&Canada": "US&Canada", "Research&Dev": "Research&Dev", "R&D ": "R&D", "R&D team": "R&D team",
            "a </": "a </", "5 & 6": "5 & 6", "R&9": "R&9",
        }
        for value, expected in cases.items():
            self.assertEqual(text(value), expected, value)
        self.assertEqual(text(None), "")
        self.assertEqual(text(5), "")

    def test_employer_board_fields_are_still_decoded_exactly_once(self):
        # ats.plain() escapes plain-text API fields before normalize_job reads them as HTML.
        for value in ("Senior R&D", "R&D", "AT&T", "C&C <Generals>", "Fish &amp; Chips"):
            self.assertEqual(text(plain(value)), value, value)


if __name__ == "__main__":
    unittest.main()
