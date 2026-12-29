/**
 * Closed listings ("tombstones"): what the site keeps about a job after it closes.
 *
 * When the scraper closes a listing (agent/lifecycle.py) it leaves `src/lib/jobs.json` and a small
 * record without the description is kept in `src/lib/closed-jobs.json` for a grace period. The
 * build (scripts/build-job-data.ts) turns those records, plus any listing that aged out or expired
 * between the last scrape and the build, into shards keyed by the listing ID, served like the
 * detail chunks: Worker-only static assets on Cloudflare, files on Node hosts. Nothing here is in
 * the bundled index.
 *
 * During the grace period the old URL renders a "this role has closed" page (noindex, no
 * JobPosting); afterwards it is a normal 404. Browser-safe: no Node imports.
 */
import policy from '../../agent/lifecycle_policy.json';
import { DAY, MAX_JOB_AGE_DAYS, stableId, type CatalogJob, type JobSummary } from './jobs';
import { resolveEligibility } from './locations';

export type ClosedReason = 'aged' | 'expired' | 'removed';

export interface ClosedJob {
  id: string;
  /** Canonical slug the listing had while it was open. */
  slug: string;
  title: string;
  company: string;
  source: string;
  /** Publication (or, with `dateKind`, source update) date while open; may be empty. */
  posted_at: string;
  dateKind?: 'updated';
  closedAt: string;
  reason: ClosedReason;
  /** How the closure was established: age_limit, valid_through, feed_absence, link_check:<signal>. */
  evidence?: string;
  /** End of the grace period; the URL is a 404 from then on. */
  expiresAt: string;
  /** Last time the listing was seen in its source feed or verified open at the source. */
  lastConfirmedOpen?: string;
  location?: string;
  role?: string;
  skills?: string[];
  tags: string[];
  experience?: string;
  employmentType?: string;
}

/** Days a closed listing's URL keeps explaining what happened (agent/lifecycle_policy.json). */
export const CLOSED_GRACE_DAYS: number = policy.tombstone_grace_days;
export const CLOSED_JOBS_FILE = 'src/lib/closed-jobs.json';
export const CLOSED_JOBS_DIR = 'src/generated/closed-jobs';
/** Worker-only static assets (see job-files.ts#JOB_DETAILS_ASSET_PATH). */
export const CLOSED_JOBS_ASSET_PATH = '/cdn-cgi/devjobs/closed-jobs';

/** Shard name: the first two hex digits of the ID (256 shards); other IDs are hashed first. */
export function closedShard(id: string): string {
  const hex = /^[0-9a-f]{8}$/.test(id) ? id : stableId(id);
  return hex.slice(0, 2);
}

/**
 * IDs a URL slug may refer to, the same way catalog.ts#findJob resolves open listings: the slug
 * itself (`/jobs/<id>`) and the ID suffix of a canonical or stale slug (`/jobs/<title>-<id>`).
 */
export function closedIdCandidates(slug: string): string[] {
  const candidates = [slug];
  const suffix = /-([0-9a-f]{8})$/.exec(slug)?.[1];
  if (suffix) candidates.unshift(suffix);
  return [...new Set(candidates)].filter((id) => /^[a-zA-Z0-9_-]{1,80}$/.test(id));
}

export function isLiveTombstone(job: Pick<ClosedJob, 'expiresAt'>, now = Date.now()): boolean {
  const expires = Date.parse(job.expiresAt);
  return Number.isFinite(expires) && expires > now;
}

/**
 * The instant an open listing closes on its own: the source's expiry date or the age limit,
 * whichever comes first. undefined when neither date is usable.
 *
 * This is the same instant `closureOf` reports as `closedAt` for a listing with a valid
 * `posted_at`, and the one the catalog's open/closed rule (data.ts isClosed, catalog.ts
 * isArchived) switches at. The JobPosting `validThrough` (seo.ts#jobSchema) uses it so Google
 * drops the job when the listing closes. Keep them in step if the closing rule changes
 * (tests/seo.test.ts checks they agree).
 */
export function closesAt(
  job: Pick<JobSummary, 'posted_at'> & { validThrough?: string },
): number | undefined {
  const aged = Date.parse(job.posted_at) + MAX_JOB_AGE_DAYS * DAY;
  const expires = job.validThrough ? Date.parse(job.validThrough) : NaN;
  const times = [aged, expires].filter(Number.isFinite);
  return times.length ? Math.min(...times) : undefined;
}

/** When and why a listing closed by age or expiry, for listings the scraper has not closed yet. */
export function closureOf(
  job: Pick<JobSummary, 'posted_at'> & { validThrough?: string },
  now = Date.now(),
): { closedAt: string; reason: ClosedReason; evidence: string } | undefined {
  const aged = Date.parse(job.posted_at) + MAX_JOB_AGE_DAYS * DAY;
  const expires = job.validThrough ? Date.parse(job.validThrough) : NaN;
  const candidates: [number, ClosedReason, string][] = [];
  if (Number.isFinite(expires) && expires <= now)
    candidates.push([expires, 'expired', 'valid_through']);
  if (Number.isFinite(aged) && aged <= now) candidates.push([aged, 'aged', 'age_limit']);
  if (!job.posted_at || !Number.isFinite(Date.parse(job.posted_at)))
    candidates.push([now, 'aged', 'age_limit']);
  if (!candidates.length) return undefined;
  const [time, reason, evidence] = candidates.sort((a, b) => a[0] - b[0])[0];
  return { closedAt: new Date(time).toISOString(), reason, evidence };
}

/** Tombstone for an open-catalog record that has since aged out or expired. */
export function closedFromListing(
  job: Pick<
    JobSummary,
    | 'id'
    | 'slug'
    | 'title'
    | 'company'
    | 'source'
    | 'posted_at'
    | 'dateKind'
    | 'location'
    | 'tags'
    | 'experience'
    | 'employmentType'
    | 'role'
    | 'skills'
  > & { validThrough?: string; lastConfirmedOpen?: string; lastSeenAt?: string },
  now = Date.now(),
): ClosedJob | undefined {
  const closure = closureOf(job, now);
  if (!closure) return undefined;
  const confirmed = job.lastConfirmedOpen ?? job.lastSeenAt;
  return {
    id: job.id,
    slug: job.slug,
    title: job.title,
    company: job.company,
    source: job.source,
    posted_at: job.posted_at,
    ...(job.dateKind ? { dateKind: job.dateKind } : {}),
    ...closure,
    expiresAt: new Date(Date.parse(closure.closedAt) + CLOSED_GRACE_DAYS * DAY).toISOString(),
    ...(confirmed ? { lastConfirmedOpen: confirmed } : {}),
    ...(job.location ? { location: job.location } : {}),
    ...(job.role ? { role: job.role } : {}),
    ...(job.skills?.length ? { skills: job.skills } : {}),
    tags: job.tags.slice(0, 12),
    ...(job.experience ? { experience: job.experience } : {}),
    ...(job.employmentType ? { employmentType: job.employmentType } : {}),
  };
}

/**
 * Listing-shaped view for related-job matching (related-jobs.ts); never shown as a listing.
 * Where it hired comes from its location text (tombstones keep no source country list), so
 * "Similar roles" on a closed page suggest roles open to the same applicants.
 */
export function closedSummary(job: ClosedJob): CatalogJob {
  const place = resolveEligibility(job.location ?? '');
  return {
    id: job.id,
    slug: job.slug,
    title: job.title,
    company: job.company,
    url: '',
    source: job.source,
    posted_at: job.posted_at,
    salary: '',
    location: job.location ?? '',
    tags: job.tags,
    excerpt: '',
    experience: job.experience ?? '',
    employmentType: job.employmentType ?? '',
    archived: true,
    ...(job.skills?.length ? { skills: job.skills } : {}),
    ...(job.role ? { role: job.role } : {}),
    ...(place.countries.length ? { countries: place.countries } : {}),
    ...(place.regions.length ? { regions: place.regions } : {}),
    ...(place.worldwide ? { worldwide: true } : {}),
  };
}

/** One shard file: tombstones by ID. */
export type ClosedShard = Record<string, ClosedJob>;

/**
 * Find a live tombstone for a slug. `loadShard` returns the shard's records (empty when the shard
 * does not exist). Expired tombstones are ignored, so the URL becomes a 404 on time even when no
 * build happened since the grace period ended.
 */
export async function resolveClosedJob(
  slug: string,
  loadShard: (shard: string) => Promise<ClosedShard>,
  now = Date.now(),
): Promise<ClosedJob | undefined> {
  for (const id of closedIdCandidates(slug)) {
    const job = (await loadShard(closedShard(id)))[id];
    if (job && (slug === job.slug || slug === job.id || slug.endsWith(`-${job.id}`)))
      if (isLiveTombstone(job, now)) return job;
  }
  return undefined;
}
