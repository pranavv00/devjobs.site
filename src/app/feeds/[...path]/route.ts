import { feedPages, feedXml, findFeedPage } from '@/shared/hub-feed';
import { feedPath } from '@/shared/hubs';

// One feed per indexable single-facet landing page, prerendered at build time (each reads up to
// FEED_ITEMS job descriptions from the detail chunks).
export const revalidate = 3600;
export const dynamicParams = false;
export function generateStaticParams() {
  return feedPages().map((page) => ({ path: feedPath(page).split('/').slice(2) }));
}
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const page = findFeedPage(`/feeds/${(await params).path.join('/')}`);
  if (!page) return new Response('Not found', { status: 404 });
  return new Response(await feedXml(page), {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  });
}
