/**
 * Server-side job catalog for the Next.js app.
 *
 * Unlike ./data (which bundles the full ~45 MB snapshot and is still used by the Astro app and
 * tests), this module bundles only the listing index and reads full job records on demand.
 */
import generatedIndex from '../generated/job-index.json';
import { DAY, MAX_JOB_AGE_DAYS, legacyJobSlug, type Job } from './jobs';
import {
  JOB_DETAILS_ASSET_PATH,
  JOB_DETAILS_CHUNK_SIZE,
  JOB_DETAILS_DIR,
  detailChunk,
  type IndexedJob,
  type JobIndex,
} from './job-files';

export { toSummary } from './jobs';
export type { IndexedJob } from './job-files';

const database = (generatedIndex as JobIndex).jobs;

function isArchived(job: IndexedJob, now: number): boolean {
  return (
    job.archived ||
    now - Date.parse(job.posted_at) > MAX_JOB_AGE_DAYS * DAY ||
    Boolean(job.validThrough && Date.parse(job.validThrough) <= now)
  );
}

// Archival depends on the clock; recompute at most once a minute instead of on every call.
let snapshot: { minute: number; all: IndexedJob[]; active: IndexedJob[] } | undefined;
function current() {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  if (snapshot?.minute !== minute) {
    const all = database.map((job) => ({ ...job, archived: isArchived(job, now) }));
    snapshot = { minute, all, active: all.filter((job) => !job.archived) };
  }
  return snapshot;
}

export function getAllJobs(): IndexedJob[] {
  return current().all;
}
export function getActiveJobs(): IndexedJob[] {
  return current().active;
}
export function findJob(slug: string): IndexedJob | undefined {
  const all = getAllJobs();
  return (
    all.find((job) => job.slug === slug || job.id === slug) ??
    all.find((job) => legacyJobSlug(job) === slug)
  );
}

/** Workers static assets binding, present only when running on Cloudflare via OpenNext. */
function cloudflareAssets(): { fetch(input: string): Promise<Response> } | undefined {
  // OpenNext stores the request context under this global symbol (see getCloudflareContext).
  const context = (globalThis as Record<symbol, { env?: { ASSETS?: unknown } } | undefined>)[
    Symbol.for('__cloudflare-context__')
  ];
  return context?.env?.ASSETS as { fetch(input: string): Promise<Response> } | undefined;
}

async function readChunk(chunk: number): Promise<Job[]> {
  const assets = cloudflareAssets();
  if (assets) {
    const response = await assets.fetch(
      `https://assets.local${JOB_DETAILS_ASSET_PATH}/${chunk}.json`,
    );
    if (!response.ok) throw new Error(`Job details chunk ${chunk}: HTTP ${response.status}`);
    return response.json();
  }
  const [{ readFile }, { join }] = await Promise.all([
    import('node:fs/promises'),
    import('node:path'),
  ]);
  return JSON.parse(await readFile(join(process.cwd(), JOB_DETAILS_DIR, `${chunk}.json`), 'utf8'));
}

// Small per-instance cache; chunks are immutable for the lifetime of a deployment.
const chunkCache = new Map<number, Promise<Job[]>>();
function loadChunk(chunk: number): Promise<Job[]> {
  let pending = chunkCache.get(chunk);
  if (!pending) {
    pending = readChunk(chunk);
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
  if (detail?.slug !== job.slug) throw new Error(`Job details missing for ${job.slug}`);
  return { ...detail, archived: job.archived };
}

export function loadJobs(jobs: IndexedJob[]): Promise<Job[]> {
  return Promise.all(jobs.map(loadJob));
}
