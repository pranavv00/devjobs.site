import { getActiveJobs } from '@/shared/catalog';
// IDs of every open listing, so the Saved board can mark saved jobs that are no longer listed.
// The browser downloads the whole list and checks its own saved IDs against it: saved jobs never
// leave the browser (see the privacy page), which a "which of these are open?" request would
// break. About 60 KB, 27 KB gzipped, for ~5,450 jobs (Dec 2026); fetched only when someone has saved jobs.
// Duplicates are included: a saved copy of a duplicate listing is still open.
export const revalidate = 3600;
export function GET() {
  const ids = getActiveJobs({ includeDuplicates: true })
    .map((job) => job.id)
    .sort();
  return Response.json(
    { ids },
    {
      headers: {
        // Short shared lifetime: a proxy holding an old list after a deploy would mark jobs saved
        // from the new listings as closed. The Worker's own cache is per build, so it's safe.
        'Cache-Control': 'public, max-age=0, s-maxage=60',
        'X-Robots-Tag': 'noindex',
      },
    },
  );
}
