"""clean_html decodes a description whose markup arrives HTML-encoded, even with a real tag after it.

Arbeitnow sends some descriptions encoded ("&lt;div class=...&gt;&lt;p&gt;...") and then appends
one real "<p>Find Jobs in ... on Arbeitnow</p>". That one real tag used to switch decoding off, and
the job page showed the raw HTML source. Fixtures only; nothing is fetched or written.
"""
import unittest
from html import escape

from agent.main import merge_jobs
from agent.normalize import clean_html, description_sections, normalize_job
from agent.tests.test_sources import BASE, NOW

MARKUP = ('<div class="content-intro"><p>About <strong>us</strong> &amp; you</p></div>'
          '<h3>Requirements</h3><ul><li>Python</li><li>SQL</li></ul>')
FOOTER = "<p>Find Jobs in United Kingdom on Arbeitnow</p>"
# What the feed sends: the employer's markup encoded once, then Arbeitnow's own real paragraph.
ARBEITNOW_SHAPE = escape(MARKUP, quote=False) + FOOTER
DECODED = ("<p><p>About <strong>us</strong> &amp; you</p></p>"
           "<h3>Requirements</h3><ul><li>Python</li><li>SQL</li></ul>" + FOOTER)


class EncodedDescriptionTests(unittest.TestCase):
    def test_encoded_markup_followed_by_a_real_paragraph_is_decoded(self):
        result = clean_html(ARBEITNOW_SHAPE)
        self.assertEqual(result, DECODED)
        self.assertNotIn("&lt;", result)
        self.assertNotIn("content-intro", result)  # attributes are still stripped after decoding

    def test_the_decoded_description_gets_its_sections(self):
        job = normalize_job("Arbeitnow UK", **{**BASE, "description": ARBEITNOW_SHAPE}, now=NOW)
        self.assertEqual(job["description"], DECODED)
        self.assertEqual(job["sections"], description_sections(DECODED))
        self.assertIn("requirements", job["sections"])

    def test_a_fully_encoded_description_is_decoded_as_before(self):
        self.assertEqual(clean_html(escape(MARKUP, quote=False)), DECODED.removesuffix(FOOTER))

    def test_a_short_encoded_description_is_decoded_too(self):
        # One encoded block and one real tag: a count of tags would call this a tie.
        self.assertEqual(clean_html("&lt;p&gt;Short role text.&lt;/p&gt;" + FOOTER), "<p>Short role text.</p>" + FOOTER)

    def test_real_html_that_quotes_tags_as_text_is_left_alone(self):
        # Real markup comes first, so nothing is decoded, however many tags the text quotes.
        for quoted in (
            "<p>You write semantic HTML: &lt;h1&gt; to &lt;h6&gt;, &lt;p&gt; and &lt;ul&gt; instead of &lt;div&gt; soup.</p>",
            "<p>Take-home task: fix this markup.</p>&lt;div&gt;&lt;p&gt;Hello&lt;/p&gt;&lt;/div&gt;&lt;ul&gt;&lt;li&gt;x&lt;/li&gt;&lt;/ul&gt;",
            "<p>Use &lt;p&gt; for paragraphs.</p>",
        ):
            self.assertEqual(clean_html(quoted), quoted)
        # A sentence that only begins with a quoted tag name, before the real markup, stays text.
        sentence = "&lt;div&gt; soup is what we avoid.<p>We write semantic HTML.</p>"
        self.assertEqual(clean_html(sentence), sentence)

    def test_encoded_scripts_are_still_removed_after_decoding(self):
        result = clean_html("&lt;p&gt;Hello&lt;/p&gt;&lt;div&gt;&lt;script&gt;x()&lt;/script&gt;&lt;/div&gt;" + FOOTER)
        self.assertNotIn("script", result)
        self.assertNotIn("x()", result)
        self.assertIn("<p>Hello</p>", result)

    def test_cleaning_again_does_not_decode_a_second_time(self):
        # The stored description is re-cleaned on every refresh (main.merge_jobs).
        once = clean_html(ARBEITNOW_SHAPE)
        self.assertEqual(clean_html(once), once)
        # The employer's own markup shows a code sample (encoded once by the employer, then again
        # by the feed). The sample must still be text after the first pass and after later ones.
        sample = "&lt;div&gt;&lt;p&gt;Hi&lt;/p&gt;&lt;/div&gt;&lt;ul&gt;&lt;/ul&gt;&lt;h1&gt;x&lt;/h1&gt;"
        employer = f"<p>Fix this snippet:</p>{sample}<p>Thanks</p>"
        first = clean_html(escape(employer, quote=False) + FOOTER)
        self.assertEqual(first, employer + FOOTER)
        self.assertEqual(clean_html(first), first)

    def test_a_stored_record_heals_on_the_next_refresh(self):
        stored = {**BASE, "source": "Arbeitnow UK", "description": ARBEITNOW_SHAPE,
                  "posted_at": "2026-10-20T10:00:00+00:00", "last_seen_at": NOW.isoformat()}
        [healed] = merge_jobs([stored], [], now=NOW)
        self.assertEqual(healed["description"], DECODED)


if __name__ == "__main__":
    unittest.main()
