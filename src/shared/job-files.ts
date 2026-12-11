import type { Job, JobFacts, JobSummary } from './jobs';

/**
 * Layout of the generated job data (see scripts/build-job-data.ts).
 *
 * The scraped snapshot is ~45 MB, mostly full descriptions. Bundling it into the server exceeds
 * Cloudflare's Worker size limit, so the build splits it into a small listing index that is
 * bundled, and detail chunks that are read on demand by the job detail page and the RSS feed.
 */
export const JOB_INDEX_FILE = 'src/generated/job-index.json';
export const JOB_DETAILS_DIR = 'src/generated/job-details';
/** Cloudflare serves `cdn-cgi/*` assets to the Worker's ASSETS binding only, never publicly. */
export const JOB_DETAILS_ASSET_PATH = '/cdn-cgi/devjobs/job-details';
/** ~25 jobs per file keeps each read small (~150 KB) and the file count far below asset limits. */
export const JOB_DETAILS_CHUNK_SIZE = 25;

/**
 * Listing-only record: enough for search, cards, sitemap, API, syndication checks, facets,
 * statistics and curation. Server-only facts (regions, pay, quality, company key, duplicate group)
 * are dropped by `toSummary` before anything reaches a browser.
 */
export type IndexedJob = JobSummary &
  JobFacts &
  Pick<Job, 'allowSyndication' | 'validThrough'> & {
    /** Position in the snapshot; locates the full record in its detail chunk. */
    detail: number;
  };

/**
 * Decoded view of the index. The file itself is `EncodedJobs` (see job-codec.ts#encodeIndex);
 * read it through `decodeIndex`.
 */
export interface JobIndex {
  generatedAt: string;
  jobs: IndexedJob[];
}

export function detailChunk(position: number): number {
  return Math.floor(position / JOB_DETAILS_CHUNK_SIZE);
}
