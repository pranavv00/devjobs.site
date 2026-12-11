import { getActiveJobs, toSummary } from '@/shared/catalog';
import { encodeSummaries } from '@/shared/job-codec';
// Listings for in-browser skill matching. Served as a cacheable static file instead of being
// embedded in /matches, so visitors without saved skills never download it. Compact column
// encoding of browser-safe summaries (no excerpts); read it with `decodeSummaries` from
// '@/shared/job-codec'.
export const revalidate = 3600;
export function GET() {
  return Response.json(encodeSummaries(getActiveJobs().map(toSummary)), {
    headers: {
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
      'X-Robots-Tag': 'noindex',
    },
  });
}
