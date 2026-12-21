import test from 'node:test';
import assert from 'node:assert/strict';
import { listingHistory } from '../src/components/jobs/format';

const at = (posted_at: string, firstSeenAt?: string) => ({ posted_at, firstSeenAt });

test('listingHistory: shown only when we saw the listing before the source’s date', () => {
  // Same day, or we found it later than it was posted: nothing new to say.
  assert.equal(listingHistory(at('2026-12-10T08:00:00Z', '2026-12-10T02:00:00Z')), undefined);
  assert.equal(listingHistory(at('2026-12-01T00:00:00Z', '2026-12-15T00:00:00Z')), undefined);
  // Missing or unparseable dates: nothing.
  assert.equal(listingHistory(at('2026-12-10T00:00:00Z')), undefined);
  assert.equal(listingHistory(at('', '2026-12-01T00:00:00Z')), undefined);
  // Seen 3 days before the source's date: shown, not called re-dated.
  assert.deepEqual(listingHistory(at('2026-12-10T00:00:00Z', '2026-12-07T00:00:00Z')), {
    firstSeen: '2026-12-07T00:00:00Z',
    redated: false,
  });
  // Seen 40 days before: the source re-dated a role it was already listing.
  assert.deepEqual(listingHistory(at('2026-12-10T00:00:00Z', '2026-10-31T00:00:00Z')), {
    firstSeen: '2026-10-31T00:00:00Z',
    redated: true,
  });
  // Boundaries: exactly 1 day is shown, exactly 7 days counts as re-dated.
  assert.equal(listingHistory(at('2026-12-10T00:00:00Z', '2026-12-09T00:00:00Z'))?.redated, false);
  assert.equal(listingHistory(at('2026-12-10T00:00:00Z', '2026-12-03T00:00:00Z'))?.redated, true);
});
