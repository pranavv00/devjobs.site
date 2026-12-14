import { getActiveJobs, loadJobs } from '@/shared/catalog';
import { filterJobs, filtersFromParams, filtersToParams } from '@/shared/jobs';
import { feedJobs, rssFeed } from '@/shared/seo';

export async function GET(request: Request) {
  const filters = filtersFromParams(new URL(request.url).searchParams);
  filters.sort = 'newest';
  const params = filtersToParams(filters);
  const query = params.size ? `?${params}` : '';
  const matches = filterJobs(feedJobs(getActiveJobs()), filters)
    .sort((a, b) => Date.parse(b.posted_at) - Date.parse(a.posted_at))
    .slice(0, 25);
  const label = [...params].map(([key, value]) => `${key}=${value}`).join(', ');
  const xml = rssFeed(await loadJobs(matches), {
    title: label ? `DevJobs — ${label}` : 'DevJobs — Latest jobs',
    path: '/jobs' + query,
    self: '/api/alerts' + query,
  });
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'private, max-age=300',
      'X-Robots-Tag': 'noindex',
    },
  });
}
