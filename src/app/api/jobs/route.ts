import { getActiveJobs, loadJob, toSummary, type IndexedJob } from '@/shared/catalog';
import { filterJobs, filtersFromParams, type JobSummary } from '@/shared/jobs';
import { canSyndicate } from '@/shared/sources';
import { LIMIT_DEFAULT, LIMIT_MAX, PAGE_MAX } from './parameters';

/**
 * Public, documented API: see /api/openapi.json (src/app/api/openapi.json/route.ts).
 *
 * The bundled index has no excerpts (size budget), so the returned page is completed from the
 * detail chunks; a chunk that cannot be read leaves that listing's excerpt empty.
 */
async function withExcerpts(page: JobSummary[], listings: Map<string, IndexedJob>) {
  return Promise.all(
    page.map(async (job) => {
      const listing = listings.get(job.slug);
      if (!listing) return job;
      try {
        return { ...job, excerpt: (await loadJob(listing)).excerpt };
      } catch (error) {
        console.error(error);
        return job;
      }
    }),
  );
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const listings = getActiveJobs().filter(canSyndicate);
  // Summaries keep the response shape; stated time zones ride along only for the `tz` filter.
  const jobs = filterJobs(
    listings.map((job) => ({
      ...toSummary(job),
      ...(job.timezones ? { timezones: job.timezones } : {}),
    })),
    filtersFromParams(params),
  );
  const integer = (value: string | null, fallback: number) =>
    value && /^\d+$/.test(value) ? Number(value) : fallback;
  const page = Math.max(1, Math.min(integer(params.get('page'), 1), PAGE_MAX));
  const limit = Math.max(1, Math.min(integer(params.get('limit'), LIMIT_DEFAULT), LIMIT_MAX));
  const slice = jobs.slice((page - 1) * limit, page * limit).map(toSummary);
  return Response.json(
    {
      jobs: await withExcerpts(slice, new Map(listings.map((job) => [job.slug, job]))),
      total: jobs.length,
      page,
      limit,
    },
    { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300', 'X-Robots-Tag': 'noindex' } },
  );
}
