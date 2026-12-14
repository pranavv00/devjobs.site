import { getActiveJobs, loadJob, toSummary, type IndexedJob } from '@/shared/catalog';
import { filterJobs, filtersFromParams } from '@/shared/jobs';
import { canSyndicate } from '@/shared/sources';
import { LIMIT_DEFAULT, LIMIT_MAX, PAGE_MAX } from './parameters';

/**
 * Public, documented API: see /api/openapi.json (src/app/api/openapi.json/route.ts).
 *
 * The bundled index has no excerpts (size budget), so the returned page is completed from the
 * detail chunks; a chunk that cannot be read leaves that listing's excerpt empty.
 */
async function withExcerpt(listing: IndexedJob) {
  const summary = toSummary(listing);
  try {
    return { ...summary, excerpt: (await loadJob(listing)).excerpt };
  } catch (error) {
    console.error(error);
    return summary;
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const listings = getActiveJobs().filter(canSyndicate);
  const jobs = filterJobs(listings, filtersFromParams(params));
  const integer = (value: string | null, fallback: number) =>
    value && /^\d+$/.test(value) ? Number(value) : fallback;
  const page = Math.max(1, Math.min(integer(params.get('page'), 1), PAGE_MAX));
  const limit = Math.max(1, Math.min(integer(params.get('limit'), LIMIT_DEFAULT), LIMIT_MAX));
  const slice = jobs.slice((page - 1) * limit, page * limit);
  return Response.json(
    {
      jobs: await Promise.all(slice.map(withExcerpt)),
      total: jobs.length,
      page,
      limit,
    },
    { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300', 'X-Robots-Tag': 'noindex' } },
  );
}
