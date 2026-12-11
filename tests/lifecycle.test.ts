import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import * as catalog from '../src/shared/catalog';
import * as data from '../src/shared/data';
import {
  CLOSED_GRACE_DAYS,
  CLOSED_JOBS_DIR,
  closedFromListing,
  closedIdCandidates,
  closedShard,
  closureOf,
  resolveClosedJob,
  type ClosedJob,
  type ClosedShard,
} from '../src/shared/closed-jobs';
import { decodeIndex } from '../src/shared/job-codec';
import { JOB_INDEX_FILE } from '../src/shared/job-files';
import { DAY, MAX_JOB_AGE_DAYS, generateJobSlug } from '../src/shared/jobs';
import policy from '../agent/lifecycle_policy.json';

const NOW = Date.parse('2026-12-11T00:00:00Z');
const RAW_TOMBSTONE = {
  url: 'https://jobicy.com/jobs/160981-associate-software-engineer-2',
  source: 'Jobicy',
  source_id: '160981',
  title: 'Associate Software Engineer',
  company: 'Example &amp; Co',
  posted_at: '2026-11-10T08:51:00+00:00',
  first_seen_at: '2026-11-10T09:00:00+00:00',
  last_confirmed_open: '2026-11-12T05:56:00+00:00',
  tags: ['TypeScript', 'React'],
  categories: ['Software Engineering'],
  closed_at: '2026-12-01T00:05:00+00:00',
  reason: 'removed',
  evidence: 'link_check:410',
  expires_at: '2026-12-31T00:05:00+00:00',
};

function shards(): Map<string, ClosedShard> {
  const found = new Map<string, ClosedShard>();
  for (const name of readdirSync(CLOSED_JOBS_DIR))
    found.set(
      name.replace(/\.json$/, ''),
      JSON.parse(readFileSync(join(CLOSED_JOBS_DIR, name), 'utf8')),
    );
  return found;
}
const memoryLoader = (records: ClosedJob[]) => async (shard: string) =>
  Object.fromEntries(
    records.filter((job) => closedShard(job.id) === shard).map((job) => [job.id, job]),
  );

test('the grace period comes from the one policy file the scraper also reads', () => {
  assert.equal(CLOSED_GRACE_DAYS, policy.tombstone_grace_days);
  assert.equal(MAX_JOB_AGE_DAYS, policy.max_job_age_days);
});

test('the bundled index contains no closed listing', () => {
  const index = JSON.parse(readFileSync(JOB_INDEX_FILE, 'utf8'));
  const built = Date.parse(index.generatedAt);
  const listed = decodeIndex(index);
  for (const job of listed) {
    assert.ok(!job.archived, `${job.slug} is archived in the index`);
    assert.equal(closureOf(job, built), undefined, `${job.slug} was already closed at build time`);
  }
  // A closed listing is either in the index (open again) or in the shards, never both.
  const ids = new Set(listed.map((job) => job.id));
  for (const [shard, records] of shards())
    for (const [id, job] of Object.entries(records)) {
      assert.ok(!ids.has(id), `${job.slug} is both open and closed`);
      assert.equal(closedShard(id), shard);
      assert.ok(
        !('description' in job) && !('url' in job),
        'tombstones carry no description or link',
      );
    }
  // Every open catalog record is open now; snapshot listings that closed since the scrape are not.
  const closedNow = new Set(data.getClosedSnapshotJobs().map((job) => job.id));
  assert.ok(catalog.getAllJobs().every((job) => !job.archived && !closedNow.has(job.id)));
  assert.ok(data.getAllJobs().every((job) => !job.archived));
});

test('the per-job size budget of the bundled index still holds', () => {
  const file = readFileSync(JOB_INDEX_FILE);
  const { n } = JSON.parse(file.toString('utf8'));
  assert.ok(n > 1000);
  assert.ok(gzipSync(file).length / n <= 80, 'gzip bytes per job');
  assert.ok(file.length / n <= 340, 'raw bytes per job');
});

test('scraper tombstones keep the slug the open listing had', () => {
  const [open] = data.normalizeJobs(
    [{ ...RAW_TOMBSTONE, description: '<p>Ship TypeScript.</p>' }],
    NOW,
  );
  const [closed] = data.normalizeClosedJobs({ jobs: [RAW_TOMBSTONE] }, NOW);
  assert.equal(closed.slug, open.slug);
  assert.equal(closed.id, open.id);
  assert.equal(closed.company, 'Example & Co');
  assert.equal(closed.reason, 'removed');
  assert.equal(closed.evidence, 'link_check:410');
  assert.equal(closed.lastConfirmedOpen, '2026-11-12T05:56:00.000Z');
  assert.ok(closed.skills?.includes('typescript'));
  // Malformed records are dropped, not guessed.
  assert.deepEqual(data.normalizeClosedJobs({ jobs: [{ ...RAW_TOMBSTONE, reason: 'bored' }] }), []);
  assert.deepEqual(data.normalizeClosedJobs({ jobs: [{ ...RAW_TOMBSTONE, closed_at: '' }] }), []);
  assert.deepEqual(data.normalizeClosedJobs(null), []);
});

test('a closed slug, its ID and a stale slug resolve to the tombstone until the grace period ends', async () => {
  const [closed] = data.normalizeClosedJobs({ jobs: [RAW_TOMBSTONE] }, NOW);
  const load = memoryLoader([closed]);
  const stale = `old-title-before-a-repair-${closed.id}`;
  for (const slug of [closed.slug, closed.id, stale])
    assert.equal((await resolveClosedJob(slug, load, NOW))?.slug, closed.slug, slug);
  assert.equal(await resolveClosedJob(`unrelated-${closed.id}x`, load, NOW), undefined);
  assert.equal(await resolveClosedJob('no-such-job', load, NOW), undefined);
  const expiry = Date.parse(closed.expiresAt);
  assert.ok(await resolveClosedJob(closed.slug, load, expiry - 1));
  assert.equal(await resolveClosedJob(closed.slug, load, expiry), undefined, 'gone after grace');
  assert.deepEqual(closedIdCandidates(closed.slug), [closed.id, closed.slug]);
});

test('the catalog serves generated tombstones and never as open listings', async (t) => {
  // Tombstones depend on the snapshot and the clock: right after a scrape nothing may have aged
  // out yet and the scraper may not have closed anything, so there is nothing to serve. The
  // resolver itself is covered with a fixture above; this checks the catalog on real data when
  // the snapshot has some.
  const all = [...shards().values()].flatMap((records) => Object.values(records));
  const job = all.find((item) => Date.parse(item.expiresAt) > Date.now());
  if (!job) {
    t.skip('this snapshot has no live closed listings');
    return;
  }
  assert.equal(catalog.findJob(job.slug), undefined, 'a closed listing is not an open one');
  assert.equal((await catalog.findClosedJob(job.slug))?.slug, job.slug);
  assert.equal((await catalog.findClosedJob(`renamed-role-${job.id}`))?.slug, job.slug);
  const expired = Date.parse(job.expiresAt) + 1;
  assert.equal(await catalog.findClosedJob(job.slug, expired), undefined);
  assert.equal(await catalog.findClosedJob('no-such-job-ffffffff'), undefined);
});

test('listings that age out or expire after the scrape close at the right moment', () => {
  const posted = '2026-11-01T00:00:00.000Z';
  const base = {
    id: 'abcdef12',
    slug: generateJobSlug({ id: 'abcdef12', title: 'Go engineer', company: 'Acme' }),
    title: 'Go engineer',
    company: 'Acme',
    source: 'Jobicy',
    posted_at: posted,
    location: 'Remote',
    tags: ['Go'],
    experience: 'senior',
    employmentType: 'FULL_TIME',
    skills: ['go'],
    role: 'backend',
  };
  const agedAt = Date.parse(posted) + MAX_JOB_AGE_DAYS * DAY;
  assert.equal(closedFromListing(base, agedAt - 1), undefined);
  const aged = closedFromListing(base, agedAt + 1)!;
  assert.equal(aged.reason, 'aged');
  assert.equal(aged.closedAt, new Date(agedAt).toISOString());
  assert.equal(Date.parse(aged.expiresAt) - agedAt, CLOSED_GRACE_DAYS * DAY);
  const expiring = { ...base, validThrough: '2026-11-20T00:00:00.000Z' };
  const expired = closedFromListing(expiring, Date.parse('2026-11-21T00:00:00Z'))!;
  assert.equal(expired.reason, 'expired');
  assert.equal(expired.closedAt, expiring.validThrough);
  assert.deepEqual(expired.skills, ['go']);
});

test('detail records expose when a listing was last confirmed open', async () => {
  const [job] = data.normalizeJobs(
    [
      {
        ...RAW_TOMBSTONE,
        last_seen_at: '2026-11-20T00:00:00Z',
        last_confirmed_open: '2026-11-25T00:00:00Z',
      },
    ],
    NOW,
  );
  assert.equal(job.lastConfirmedOpen, '2026-11-25T00:00:00.000Z');
  const [legacy] = data.normalizeJobs(
    [{ ...RAW_TOMBSTONE, last_confirmed_open: undefined, last_seen_at: '2026-11-20T00:00:00Z' }],
    NOW,
  );
  assert.equal(legacy.lastConfirmedOpen, '2026-11-20T00:00:00.000Z');
  const listing = catalog.getActiveJobs()[0];
  assert.ok('lastConfirmedOpen' in (await catalog.loadJob(listing)), 'in the detail chunk');
  assert.ok(!('lastConfirmedOpen' in listing), 'not in the bundled index');
});
