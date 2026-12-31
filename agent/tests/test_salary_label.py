"""salary_details prints one amount when a source sends the same minimum and maximum.

The label is shown as is on the job page; "USD 5 – 5 / hour" read like a mistake. The structured
fields are not touched. Fixtures only; nothing is fetched or written.
"""
import unittest

from agent.normalize import salary_details


class EqualBoundsLabelTests(unittest.TestCase):
    def test_equal_bounds_show_the_amount_once(self):
        self.assertEqual(salary_details(5, 5, "USD", "hourly")["salary"], "USD 5 / hour")
        self.assertEqual(salary_details("201000", 201000.0, "aud", "yearly")["salary"], "AUD 201,000 / year")
        self.assertEqual(salary_details(7.5, 7.50, "EUR", "hour")["salary"], "EUR 7.5 / hour")
        # Bounds that print the same (two decimals) are one amount as well.
        self.assertEqual(salary_details(19.999, 20.001, "USD", "hourly")["salary"], "USD 20 / hour")

    def test_missing_currency_or_period_is_still_said(self):
        self.assertEqual(salary_details(40, 40, "", "hourly")["salary"], "40 (currency not provided) / hour")
        self.assertEqual(salary_details(40, 40, "USD", "")["salary"], "USD 40 (pay period not provided)")
        self.assertEqual(salary_details(5, 5)["salary"], "5 (currency not provided) (pay period not provided)")

    def test_structured_fields_keep_both_bounds(self):
        self.assertEqual(salary_details(5, 5, "USD", "hourly"), {
            "salary": "USD 5 / hour", "salary_min": 5.0, "salary_max": 5.0,
            "salary_currency": "USD", "salary_period": "HOUR",
        })

    def test_other_labels_are_unchanged(self):
        self.assertEqual(salary_details(50, 75, "eur", "hourly")["salary"], "EUR 50 – 75 / hour")
        self.assertEqual(salary_details(90000, 110000, "CAD", "yearly")["salary"], "CAD 90,000 – 110,000 / year")
        self.assertEqual(salary_details(None, 75, "GBP", "monthly")["salary"], "GBP Up to 75 / month")
        self.assertEqual(salary_details(60, None, "USD", "hour")["salary"], "USD From 60 / hour")
        self.assertEqual(salary_details(200, 100), {})


if __name__ == "__main__":
    unittest.main()
