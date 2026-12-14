/**
 * Server-side job catalog for the Next.js app.
 *
 * Unlike ./data (which reads the full ~45 MB snapshot and is used by the build script and tests),
 * this module bundles only the listing index and reads full job records on demand.
 *
 * Data comes from scripts/build-job-data.ts: src/generated/job-index.json is imported (bundled into
 * the server), detail chunks and closed-listing shards are read at request time through
 * `readGenerated`. Everything is per isolate: the index is decoded once at module load, and the
 * open/closed split is cached per minute of `catalogNow()` (see `current`).
 */
import generatedIndex from '../generated/job-index.json';
import { BUILD_CLOCK_MAX_AGE } from './catalog-clock';
import { companyKey } from './companies';
import { decodeIndex } from './job-codec';
import { buildCompanies, selectFeatured, type CompanyProfile } from './curation';
import { markDuplicates } from './duplicates';
import { DAY, MAX_JOB_AGE_DAYS, legacyJobSlug, type Job } from './jobs';
import {
  CLOSED_JOBS_ASSET_PATH,
  CLOSED_JOBS_DIR,
  closedFromListing,
  isLiveTombstone,
  resolveClosedJob,
  type ClosedJob,
  type ClosedShard,
} from './closed-jobs';
import {
  JOB_DETAILS_ASSET_PATH,
  JOB_DETAILS_CHUNK_SIZE,
  JOB_DETAILS_DIR,
  detailChunk,
  type IndexedJob,
} from './job-files';

export { toSummary } from './jobs';
export type { IndexedJob } from './job-files';
export type { ClosedJob } from './closed-jobs';
export type { CompanyProfile } from './curation';

// Compact column encoding (job-codec.ts); decoded once per isolate. Listing records carry an empty
// `excerpt`: the text lives in the detail chunks and is returned by `loadJob`.
const database = decodeIndex(generatedIndex);
// Not stored in the bundled index (size budget): derived once per isolate, a few milliseconds.
for (const job of database) job.companySlug ??= companyKey(job.company);

/** Environment variable that pins the catalog's clock (epoch milliseconds); see `catalogNow`. */
export const CATALOG_CLOCK_ENV = 'DEVJOBS_CATALOG_CLOCK';

/** When the bundled index was generated: the clock the build used for everything it prerendered. */
const BUILT_AT = Date.parse((generatedIndex as { generatedAt?: string }).generatedAt ?? '');
/** A deploy older than this (three missed refreshes) stops trusting its build clock. */
export { BUILD_CLOCK_MAX_AGE };

/**
 * The clock that decides which listings are open.
 *
 * One deploy serves one catalog: while the build is fresh this is the build's own time, not the
 * request's. Build-time pages and on-demand routes share that clock. If an on-demand route
 * judged "older than 30 days" by the request time, a
 * listing ageing out between two refreshes would make a prerendered page link to a page that now
 * 404s, or leave a sitemap URL noindex. The listing simply closes at the next refresh instead,
 * at most 12 hours later. If refreshes stop for longer than BUILD_CLOCK_MAX_AGE the real clock
 * takes over, so a stalled pipeline cannot keep expired listings open indefinitely.
 *
 * DEVJOBS_CATALOG_CLOCK (epoch milliseconds) overrides both; the SEO gate and tests use it.
 */
export function catalogNow(): number {
  const pinned = typeof process === 'undefined' ? undefined : process.env[CATALOG_CLOCK_ENV];
  const value = pinned ? Number(pinned) : NaN;
  if (Number.isFinite(value) && value > 0) return value;
  const now = Date.now();
  return BUILT_AT <= now && now - BUILT_AT < BUILD_CLOCK_MAX_AGE ? BUILT_AT : now;
}

function isArchived(job: IndexedJob, now: number): boolean {
  return (
    job.archived ||
    now - Date.parse(job.posted_at) > MAX_JOB_AGE_DAYS * DAY ||
    Boolean(job.validThrough && Date.parse(job.validThrough) <= now)
  );
}

// Closing depends on the clock; recompute at most once a minute instead of on every call. A listing
// that ages out or expires after the build is closed from then on, like the ones the scraper and
// the build removed: not listed, and its URL resolves through `findClosedJob`.
// Duplicate primaries depend on it too (an expired primary hands over to a live duplicate).
let snapshot:
  | {
      minute: number;
      all: IndexedJob[];
      closed: IndexedJob[];
      active: IndexedJob[];
      withDuplicates: IndexedJob[];
      companies?: CompanyProfile[];
    }
  | undefined;
function current() {
  const now = catalogNow();
  const minute = Math.floor(now / 60_000);
  if (snapshot?.minute !== minute) {
    const open: IndexedJob[] = [];
    const closed: IndexedJob[] = [];
    for (const job of database) (isArchived(job, now) ? closed : open).push(job);
    // Copies: markDuplicates marks in place, and `database` must stay untouched between snapshots.
    const all = markDuplicates(open.map((job) => ({ ...job, archived: false })));
    snapshot = {
      minute,
      all,
      closed,
      withDuplicates: all,
      active: all.filter((job) => !job.duplicateOf),
    };
  }
  return snapshot;
}

/** Every open listing, including cross-source duplicates (for URL resolution). */
export function getAllJobs(): IndexedJob[] {
  return current().all;
}
/**
 * Live listings in snapshot order (newest first). Cross-source duplicates are folded into their
 * primary (which carries `alsoListedOn`) unless `includeDuplicates` is set.
 */
export function getActiveJobs(options: { includeDuplicates?: boolean } = {}): IndexedJob[] {
  return options.includeDuplicates ? current().withDuplicates : current().active;
}
/**
 * Resolves canonical slugs, IDs and legacy slugs of open listings, including duplicates. A stale
 * canonical slug (the title or company text changed, e.g. a source encoding repair) still
 * resolves through the ID it ends with, so callers can redirect instead of returning 404.
 * Closed listings resolve through `findClosedJob`.
 */
export function findJob(slug: string): IndexedJob | undefined {
  const all = getAllJobs();
  return (
    all.find((job) => job.slug === slug || job.id === slug) ??
    all.find((job) => legacyJobSlug(job) === slug) ??
    all.find((job) => slug.endsWith(`-${job.id}`))
  );
}

/** Homepage selection from live primaries (see curation.ts#selectFeatured). */
export function featuredJobs(n = 12): IndexedJob[] {
  return selectFeatured(getActiveJobs(), n);
}
/** Canonical company registry over live primaries, most active first. */
export function getCompanies(): CompanyProfile[] {
  const state = current();
  return (state.companies ??= buildCompanies(state.active));
}
export function findCompany(slug: string): CompanyProfile | undefined {
  return getCompanies().find((company) => company.slug === slug);
}
/** Live primary listings for one company slug. */
export function companyJobs(slug: string): IndexedJob[] {
  return getActiveJobs().filter((job) => job.companySlug === slug);
}

/** Workers static assets binding, present only when running on Cloudflare via OpenNext. */
function cloudflareAssets(): { fetch(input: string): Promise<Response> } | undefined {
  // OpenNext stores the request context under this global symbol (see getCloudflareContext).
  const context = (globalThis as Record<symbol, { env?: { ASSETS?: unknown } } | undefined>)[
    Symbol.for('__cloudflare-context__')
  ];
  return context?.env?.ASSETS as { fetch(input: string): Promise<Response> } | undefined;
}

/** A generated JSON file: Worker-only static asset on Cloudflare, a file on Node hosts. */
async function readGenerated<T>(assetPath: string, dir: string, name: string): Promise<T | null> {
  const assets = cloudflareAssets();
  if (assets) {
    const response = await assets.fetch(`https://assets.local${assetPath}/${name}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${assetPath}/${name}: HTTP ${response.status}`);
    return response.json();
  }
  const [{ readFile }, { join }] = await Promise.all([
    import('node:fs/promises'),
    import('node:path'),
  ]);
  try {
    return JSON.parse(await readFile(join(process.cwd(), dir, name), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function readChunk(chunk: number): Promise<Job[]> {
  const jobs = await readGenerated<Job[]>(JOB_DETAILS_ASSET_PATH, JOB_DETAILS_DIR, `${chunk}.json`);
  if (!jobs) throw new Error(`Job details chunk ${chunk} is missing`);
  return jobs;
}

// Small per-instance cache; chunks are immutable for the lifetime of a deployment.
const chunkCache = new Map<number, Promise<Job[]>>();
function loadChunk(chunk: number): Promise<Job[]> {
  let pending = chunkCache.get(chunk);
  if (!pending) {
    pending = readChunk(chunk);
    // A failed read is forgotten so the next call retries. Eviction drops the oldest entry added.
    pending.catch(() => chunkCache.delete(chunk));
    if (chunkCache.size >= 16) chunkCache.delete(chunkCache.keys().next().value!);
    chunkCache.set(chunk, pending);
  }
  return pending;
}

/** Full record (description, source metadata) for a listing from this catalog. */
export async function loadJob(job: IndexedJob): Promise<Job> {
  const chunk = await loadChunk(detailChunk(job.detail));
  const detail = chunk[job.detail % JOB_DETAILS_CHUNK_SIZE];
  // Catches an index and chunks from different builds instead of serving the wrong job.
  if (detail?.slug !== job.slug) throw new Error(`Job details missing for ${job.slug}`);
  const { duplicateOf, alsoListedOn } = job;
  return {
    ...detail,
    archived: job.archived,
    ...(duplicateOf ? { duplicateOf } : {}),
    ...(alsoListedOn ? { alsoListedOn } : {}),
  };
}

export function loadJobs(jobs: IndexedJob[]): Promise<Job[]> {
  return Promise.all(jobs.map(loadJob));
}

// Closed-listing shards are immutable per deployment; keep a few hot ones per instance.
const shardCache = new Map<string, Promise<ClosedShard>>();
function loadClosedShard(shard: string): Promise<ClosedShard> {
  let pending = shardCache.get(shard);
  if (!pending) {
    pending = readGenerated<ClosedShard>(
      CLOSED_JOBS_ASSET_PATH,
      CLOSED_JOBS_DIR,
      `${shard}.json`,
    ).then((records) => records ?? {});
    pending.catch(() => shardCache.delete(shard));
    if (shardCache.size >= 32) shardCache.delete(shardCache.keys().next().value!);
    shardCache.set(shard, pending);
  }
  return pending;
}

/**
 * A closed listing whose URL is still in its grace period: one that aged out or expired since
 * this build (from the bundled index), or one the scraper or the build closed (tombstone shards).
 * Resolves canonical slugs, IDs and stale slugs ending in the ID, like `findJob`. Open listings
 * take precedence: call this only when `findJob` found nothing.
 */
export async function findClosedJob(
  slug: string,
  now = catalogNow(),
): Promise<ClosedJob | undefined> {
  const closed = current().closed;
  const listing =
    closed.find((job) => job.slug === slug || job.id === slug) ??
    closed.find((job) => slug.endsWith(`-${job.id}`));
  const recent = listing && closedFromListing(listing, now);
  if (recent && isLiveTombstone(recent, now)) return recent;
  return resolveClosedJob(slug, loadClosedShard, now);
}
