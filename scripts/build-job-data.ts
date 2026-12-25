/**
 * Split src/lib/jobs.json into a bundled listing index and on-demand detail chunks, and write the
 * closed-listing shards (src/shared/closed-jobs.ts) from src/lib/closed-jobs.json plus any listing
 * that aged out or expired since the last scrape. Closed listings never enter the index or chunks.
 * Runs before `dev`, `build`, `typecheck`, and `test`; outputs are gitignored.
 *
 * Outputs (paths from job-files.ts and closed-jobs.ts):
 * - src/generated/job-index.json: every listing open at build time, without its description,
 *   column-encoded by job-codec.ts. src/shared/catalog.ts bundles it into the server.
 * - src/generated/job-details/<n>.json: full records, JOB_DETAILS_CHUNK_SIZE per file, in snapshot
 *   order. Read on demand by catalog.ts#loadJob.
 * - src/generated/closed-jobs/<shard>.json: tombstones keyed by ID, read by
 *   catalog.ts#findClosedJob.
 * On Cloudflare the last two are served to the Worker as static assets
 * (scripts/cloudflare-assets.ts).
 *
 * Incremental: skipped when a hash of its inputs (the snapshot, this script and every
 * src/shared/*.ts module) matches the stamp of the last successful run. `--force` rebuilds.
 * Atomic: output is written to a temp directory and renamed into place under a lock, so concurrent
 * runs never observe (or produce) a half-written index.
 */
import { createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { encodeIndex } from '../src/shared/job-codec';
import {
  CLOSED_JOBS_DIR,
  CLOSED_JOBS_FILE,
  closedShard,
  isLiveTombstone,
  type ClosedJob,
} from '../src/shared/closed-jobs';
import {
  JOB_DETAILS_CHUNK_SIZE,
  JOB_DETAILS_DIR,
  JOB_INDEX_FILE,
  type IndexedJob,
} from '../src/shared/job-files';

const GENERATED = dirname(JOB_INDEX_FILE);
const STAMP = join(GENERATED, '.inputs-hash');
const LOCK = join(GENERATED, '.build.lock');
const SNAPSHOT = 'src/lib/jobs.json';
const POLICY = 'agent/lifecycle_policy.json';
const SHARED = 'src/shared';
const LOCK_STALE_MS = 10 * 60_000;

async function inputsHash(): Promise<string> {
  const shared = (await readdir(SHARED)).filter((name) => name.endsWith('.ts')).sort();
  const files = [
    SNAPSHOT,
    CLOSED_JOBS_FILE,
    POLICY,
    'scripts/build-job-data.ts',
    ...shared.map((name) => join(SHARED, name)),
  ];
  const hash = createHash('sha256');
  for (const file of files)
    hash
      .update(`${file}\0`)
      // The tombstone file only exists once the scraper has closed something.
      .update(await readFile(file).catch(() => Buffer.from('\0absent')))
      .update('\0');
  return hash.digest('hex');
}

async function upToDate(hash: string): Promise<boolean> {
  try {
    const [stamp] = await Promise.all([
      readFile(STAMP, 'utf8'),
      stat(JOB_INDEX_FILE),
      stat(JOB_DETAILS_DIR),
      stat(CLOSED_JOBS_DIR),
    ]);
    return stamp.trim() === hash;
  } catch {
    return false;
  }
}

/** Exclusive lock file; taken over when its owner process is gone or it is older than LOCK_STALE_MS. */
async function acquireLock(): Promise<() => Promise<void>> {
  await mkdir(GENERATED, { recursive: true });
  for (let attempt = 0; ; attempt++) {
    try {
      const handle = await open(LOCK, 'wx');
      await handle.writeFile(`${process.pid}\n`);
      await handle.close();
      return () => rm(LOCK, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const age = await stat(LOCK).then(
        (info) => Date.now() - info.mtimeMs,
        () => 0,
      );
      // A lock whose owner process is gone (crashed or killed run) is taken over immediately.
      const owner = Number((await readFile(LOCK, 'utf8').catch(() => '')).trim());
      const ownerAlive = (() => {
        if (!Number.isInteger(owner) || owner <= 0) return age < 2_000; // still being written
        try {
          process.kill(owner, 0);
          return true;
        } catch (error) {
          return (error as NodeJS.ErrnoException).code === 'EPERM';
        }
      })();
      if (!ownerAlive || age > LOCK_STALE_MS) await rm(LOCK, { force: true });
      else {
        if (attempt === 0) console.log('Job data: waiting for another build to finish…');
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  }
}

/**
 * Called as `jobs.map(indexRecord)`, so `detail` is the array index: the job's position in the
 * snapshot and in the detail chunks. encodeIndex throws if a record's `detail` is not its position.
 */
function indexRecord(
  job: Awaited<ReturnType<typeof loadJobs>>[number],
  detail: number,
): IndexedJob {
  // Explicit projection: listing fields + server facts; never descriptions or source metadata.
  // A field added here also needs an encoding in job-codec.ts, or encodeIndex throws.
  return {
    id: job.id,
    slug: job.slug,
    title: job.title,
    company: job.company,
    url: job.url,
    source: job.source,
    posted_at: job.posted_at,
    ...(job.dateKind ? { dateKind: job.dateKind } : {}),
    salary: job.salary,
    location: job.location,
    tags: job.tags,
    // Lives only in the detail chunks (size budget); see job-codec.ts.
    excerpt: '',
    experience: job.experience,
    employmentType: job.employmentType,
    archived: job.archived,
    ...(job.companyLogo ? { companyLogo: job.companyLogo } : {}),
    ...(job.skills?.length ? { skills: job.skills } : {}),
    ...(job.role ? { role: job.role } : {}),
    ...(job.countries?.length ? { countries: job.countries } : {}),
    ...(job.worldwide ? { worldwide: true } : {}),
    ...(job.lang ? { lang: job.lang } : {}),
    ...(job.locationLabel ? { locationLabel: job.locationLabel } : {}),
    ...(job.regions?.length ? { regions: job.regions } : {}),
    ...(job.geo ? { geo: job.geo } : {}),
    ...(job.timezones?.length ? { timezones: job.timezones } : {}),
    ...(job.visa ? { visa: job.visa } : {}),
    ...(job.relocation ? { relocation: true as const } : {}),
    ...(job.quality !== undefined ? { quality: job.quality } : {}),
    // companySlug is derived from `company` when the catalog loads (saves ~160 KB).
    ...(job.salaryDetails ? { salaryDetails: job.salaryDetails } : {}),
    ...(job.dupGroup ? { dupGroup: job.dupGroup, dupRank: job.dupRank } : {}),
    allowSyndication: job.allowSyndication,
    ...(job.validThrough ? { validThrough: job.validThrough } : {}),
    detail,
  };
}

async function loadJobs() {
  // Imported lazily: normalising the 47 MB snapshot is the expensive part we try to skip.
  const { getAllJobs } = await import('../src/shared/data');
  return getAllJobs().map((job) => {
    // Runtime-only fields are recomputed by the catalog on every snapshot.
    const record = { ...job };
    delete record.duplicateOf;
    delete record.alsoListedOn;
    return record;
  });
}

/**
 * Live tombstones by shard: the scraper's (src/lib/closed-jobs.json) and snapshot listings that
 * aged out or expired since the scrape. Never one for a listing that is open again.
 */
async function loadClosed(openIds: Set<string>, now: number): Promise<Map<string, ClosedJob[]>> {
  const { getClosedSnapshotJobs, normalizeClosedJobs } = await import('../src/shared/data');
  const raw = await readFile(CLOSED_JOBS_FILE, 'utf8').then(JSON.parse, (error) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { jobs: [] };
    throw error;
  });
  const byId = new Map<string, ClosedJob>();
  // Scraper tombstones first: they carry the recorded reason and closing time.
  for (const job of [...normalizeClosedJobs(raw, now), ...getClosedSnapshotJobs(now)])
    if (!openIds.has(job.id) && !byId.has(job.id) && isLiveTombstone(job, now))
      byId.set(job.id, job);
  const shards = new Map<string, ClosedJob[]>();
  for (const job of byId.values()) {
    const shard = closedShard(job.id);
    shards.set(shard, [...(shards.get(shard) ?? []), job]);
  }
  return shards;
}

async function main() {
  // OpenNext sets NEXT_PRIVATE_STANDALONE for its inner `npm run build` (see scripts/build.ts).
  // OpenNext may restore generated files from a previous build. Evaluate expiry again so the
  // new deployment's prerenders and its cache lifetime start from the same catalog clock.
  const force = process.argv.includes('--force') || process.env.NEXT_PRIVATE_STANDALONE === 'true';
  const hash = await inputsHash();
  if (!force && (await upToDate(hash))) {
    console.log('Job data: inputs unchanged, skipping regeneration');
    return;
  }
  const release = await acquireLock();
  const temp = join(GENERATED, `.tmp-${process.pid}-${Date.now()}`);
  const retired = join(GENERATED, `.old-${process.pid}-${Date.now()}`);
  const retiredClosed = join(GENERATED, `.old-closed-${process.pid}-${Date.now()}`);
  try {
    // Another run may have finished while we waited for the lock.
    if (!force && (await upToDate(hash))) {
      console.log('Job data: generated by a concurrent run, skipping');
      return;
    }
    const now = Date.now();
    const jobs = await loadJobs();
    // The newest "seen in a source feed" time is when the scraper last ran. Pages show it as
    // "Data refreshed", so a code-only rebuild must not move it.
    const snapshotAt = jobs.reduce(
      (latest, job) => (job.lastSeenAt && job.lastSeenAt > latest ? job.lastSeenAt : latest),
      '',
    );
    const index = encodeIndex(
      jobs.map(indexRecord),
      new Date(now).toISOString(),
      snapshotAt || undefined,
    );
    const closedShards = await loadClosed(new Set(jobs.map((job) => job.id)), now);
    const closedTemp = join(temp, basename(CLOSED_JOBS_DIR));
    await mkdir(closedTemp, { recursive: true });
    let closedBytes = 0;
    let closedCount = 0;
    await Promise.all(
      [...closedShards].map(([shard, records]) => {
        const json = JSON.stringify(Object.fromEntries(records.map((job) => [job.id, job])));
        closedBytes += Buffer.byteLength(json);
        closedCount += records.length;
        return writeFile(join(closedTemp, `${shard}.json`), json);
      }),
    );
    const details = join(temp, basename(JOB_DETAILS_DIR));
    await mkdir(details, { recursive: true });
    const chunks = Math.ceil(jobs.length / JOB_DETAILS_CHUNK_SIZE);
    await Promise.all(
      Array.from({ length: chunks }, (_, chunk) =>
        writeFile(
          join(details, `${chunk}.json`),
          JSON.stringify(
            jobs.slice(chunk * JOB_DETAILS_CHUNK_SIZE, (chunk + 1) * JOB_DETAILS_CHUNK_SIZE),
          ),
        ),
      ),
    );
    const indexTemp = join(temp, basename(JOB_INDEX_FILE));
    const json = JSON.stringify(index);
    await writeFile(indexTemp, json);

    // Swap: each rename is atomic. Readers see either the old or the new details directory; the
    // gap between the two directory renames is a few microseconds and happens under the lock.
    // The stamp goes first and is rewritten last, so a swap that dies halfway forces a rebuild.
    await rm(STAMP, { force: true });
    await rename(JOB_DETAILS_DIR, retired).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    await rename(details, JOB_DETAILS_DIR);
    await rename(CLOSED_JOBS_DIR, retiredClosed).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    await rename(closedTemp, CLOSED_JOBS_DIR);
    await rename(indexTemp, JOB_INDEX_FILE);
    await writeFile(`${STAMP}.tmp`, hash);
    await rename(`${STAMP}.tmp`, STAMP);
    const kb = (bytes: number) => `${Math.round(bytes / 1024)} KiB`;
    console.log(
      `Job data: ${jobs.length} jobs → ${JOB_INDEX_FILE} (${kb(Buffer.byteLength(json))}, ${kb(gzipSync(json).length)} gzip) + ${chunks} detail chunks`,
    );
    console.log(
      `Job data: ${closedCount} closed listings → ${CLOSED_JOBS_DIR} (${closedShards.size} shards, ${kb(closedBytes)})`,
    );
  } finally {
    await Promise.all([
      rm(temp, { recursive: true, force: true }),
      rm(retired, { recursive: true, force: true }),
      rm(retiredClosed, { recursive: true, force: true }),
    ]);
    await release();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
