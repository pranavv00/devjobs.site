/**
 * A fixed pay amount is shown once: "USD 5 / hour", not "USD 5 – 5 / hour".
 *
 * The scraper wrote the repeated form when a source sent the same minimum and maximum; stored
 * listings still carry it, so the site collapses it when it reads the snapshot
 * (singleAmountLabel in src/shared/data.ts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJobs, singleAmountLabel } from '../src/shared/data';
import { compactSalary } from '../src/components/jobs/format';

const NOW = Date.parse('2026-10-21T12:00:00Z');
const raw = {
  title: 'Backend Engineer',
  company: 'Acme',
  url: 'https://example.com/jobs/salary-label',
  source: 'Himalayas',
  posted_at: '2026-10-20T10:00:00Z',
  description: '<p>Build things.</p>',
};

test('a repeated amount is shown once', () => {
  assert.equal(singleAmountLabel('USD 5 – 5 / hour'), 'USD 5 / hour');
  assert.equal(singleAmountLabel('AUD 201,000 – 201,000 / year'), 'AUD 201,000 / year');
  assert.equal(singleAmountLabel('EUR 7.5 – 7.5 / hour'), 'EUR 7.5 / hour');
  assert.equal(
    singleAmountLabel('40 – 40 (currency not provided) / hour'),
    '40 (currency not provided) / hour',
  );
  assert.equal(
    singleAmountLabel('USD 40 – 40 (pay period not provided)'),
    'USD 40 (pay period not provided)',
  );
  assert.equal(singleAmountLabel('USD 5 – 5'), 'USD 5');
});

test('real ranges and other labels are left exactly as they are', () => {
  for (const label of [
    'USD 5 – 50 / hour',
    'USD 50 – 5 / hour',
    'USD 55 – 5 / hour',
    'USD 5 – 5.5 / hour',
    'USD 5 – 5,000 / month',
    'CAD 90,000 – 110,000 / year',
    'GBP Up to 75 / month',
    'USD From 60 / hour',
    '$5 – $5 per hour',
    'Pay: USD 5 – 5 / hour',
    'usd 5 – 5 / hour',
    'USD 5 - 5 / hour',
    'Competitive',
    '',
  ])
    assert.equal(singleAmountLabel(label), label, label);
});

test('a stored listing with the repeated label is read with the single amount', () => {
  const stored = {
    ...raw,
    salary: 'USD 5 – 5 / hour',
    salary_min: 5,
    salary_max: 5,
    salary_currency: 'USD',
    salary_period: 'HOUR',
  };
  const [job] = normalizeJobs([stored], NOW);
  assert.equal(job.salary, 'USD 5 / hour');
  // Structured pay is untouched: filters, sorting and JobPosting markup see the same numbers.
  assert.deepEqual(job.salaryDetails, { min: 5, max: 5, currency: 'USD', period: 'HOUR' });
  // The short form on job rows was already right and is the same for both labels.
  assert.equal(compactSalary(job.salary), compactSalary('USD 5 – 5 / hour'));
  assert.equal(compactSalary(job.salary), 'USD 5 /hr');
  // A real range is read as stored.
  const [ranged] = normalizeJobs(
    [{ ...stored, salary: 'USD 50 – 75 / hour', salary_min: 50, salary_max: 75 }],
    NOW,
  );
  assert.equal(ranged.salary, 'USD 50 – 75 / hour');
});
