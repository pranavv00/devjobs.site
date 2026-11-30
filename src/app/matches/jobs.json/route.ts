import { getActiveJobs, toSummary } from '@/shared/catalog';
// Listings for in-browser skill matching. Served as a cacheable static file instead of being
// embedded in /matches, so visitors without saved skills never download it.
export const revalidate = 3600;
export function GET() {
  return Response.json(getActiveJobs().map(toSummary), {
    headers: {
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
      'X-Robots-Tag': 'noindex',
    },
  });
}
