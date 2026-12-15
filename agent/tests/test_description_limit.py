# Long descriptions: clean_html caps the stored HTML at MAX_DESCRIPTION_CHARACTERS (agent/config.py)
# to keep src/lib/jobs.json small. These tests pin what the cap may and may not do to a listing:
# keep its formatting where it can, mark it "[Description truncated]" only when text was really
# dropped, and stay stable when main.merge_jobs cleans an already stored description again.
import re
import unittest
from html import unescape
from unittest.mock import patch

from agent.normalize import clean_html

LIMIT = 2000  # a small cap keeps the fixtures readable; the real one is 60,000
NOTE = '[Description truncated]'


def plain(html):
    return re.sub(r'\s+', ' ', unescape(re.sub(r'<[^>]+>', ' ', html))).strip()


@patch('agent.normalize.MAX_DESCRIPTION_CHARACTERS', LIMIT)
class DescriptionLimitTests(unittest.TestCase):
    def test_short_descriptions_are_unchanged(self):
        html = '<p>Build <strong>APIs</strong>.</p><ul><li>Go</li><li>SQL</li></ul>'
        self.assertEqual(clean_html(html), html)

    def test_over_the_cap_keeps_formatting_of_the_blocks_that_fit(self):
        blocks = ''.join(f'<p>Paragraph {n} about the <strong>role</strong>.</p><ul><li>Point {n}</li></ul>' for n in range(200))
        result = clean_html(blocks)
        self.assertLessEqual(len(result), LIMIT)
        self.assertIn('<p>Paragraph 0 about the <strong>role</strong>.</p><ul><li>Point 0</li></ul>', result)
        self.assertTrue(result.endswith(f'<p>{NOTE}</p>'))
        # What is kept is the start of the original, block by block: nothing is cut mid-block.
        kept = plain(result.replace(f'<p>{NOTE}</p>', ''))
        self.assertTrue(plain(blocks).startswith(kept))
        self.assertRegex(kept, r'Point \d+$')

    def test_one_wrapper_around_everything_still_keeps_formatting(self):
        items = ''.join(f'<li>Responsibility number {n}</li>' for n in range(300))
        result = clean_html(f'<div><ul>{items}</ul></div>')
        self.assertLessEqual(len(result), LIMIT)
        self.assertTrue(result.startswith('<p><ul><li>Responsibility number 0</li>'))
        self.assertIn('</ul></p>', result)
        self.assertTrue(result.endswith(f'<p>{NOTE}</p>'))

    def test_markup_heavy_text_that_fits_is_not_marked_truncated(self):
        # More HTML than the cap, but its text is short: before this fix the text was flattened
        # into one paragraph and marked truncated though no text was cut.
        html = '<p>' + '<strong></strong>' * 300 + 'Short text.</p>'
        result = clean_html(html)
        self.assertNotIn(NOTE, result)
        self.assertEqual(plain(result), 'Short text.')

    def test_text_that_fits_keeps_its_paragraph_breaks(self):
        # Formatting tags push the HTML over the cap, but the text fits with one <p> per block.
        html = ''.join(f'<p><strong><em><u>Line {n}</u></em></strong></p>' for n in range(70))
        result = clean_html(html)
        self.assertNotIn(NOTE, result)
        self.assertEqual(result.count('<p>'), 70)
        self.assertEqual(plain(result), plain(html))

    def test_every_word_is_kept_when_only_the_paragraph_tags_do_not_fit(self):
        html = '<ul>' + ''.join(f'<li><strong>w{n}</strong></li>' for n in range(300)) + '</ul>'
        result = clean_html(html)
        self.assertNotIn(NOTE, result)
        self.assertEqual(plain(result), plain(html))
        self.assertLessEqual(len(result), LIMIT)

    def test_one_huge_paragraph_is_cut_as_text_and_marked(self):
        words = ' '.join(f'word{n}' for n in range(1000))
        result = clean_html(f'<p>{words}</p>')
        self.assertIn(NOTE, result)
        self.assertTrue(words.startswith(plain(result.replace(NOTE, ''))))

    def test_cleaning_a_stored_description_again_changes_nothing(self):
        for html in [
            ''.join(f'<p>Paragraph {n} &amp; more.</p>' for n in range(300)),
            '<p>' + ' '.join(f'word{n}' for n in range(1000)) + '</p>',
            '<p>' + '<strong></strong>' * 300 + 'Short text.</p>',
        ]:
            once = clean_html(html)
            self.assertEqual(clean_html(once), once)

    def test_escaped_text_is_never_cut_inside_an_entity(self):
        result = clean_html(''.join(f'<p>R&amp;D &lt;team&gt; {n}</p>' for n in range(300)))
        self.assertIsNone(re.search(r'&[a-z]*$|&[a-z]*<', result))
        self.assertLessEqual(len(result), LIMIT)


if __name__ == '__main__':
    unittest.main()
