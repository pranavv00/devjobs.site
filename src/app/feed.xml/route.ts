import { getActiveJobs, loadJobs } from '@/shared/catalog';
import { RSS_ITEM_LIMIT, feedJobs, rssFeed } from '@/shared/seo';
export const revalidate = 3600;
export async function GET() {
  // Only load full descriptions for the items the feed actually publishes.
  const jobs = await loadJobs(feedJobs(getActiveJobs()).slice(0, RSS_ITEM_LIMIT));
  return new Response(rssFeed(jobs), {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
    },
  });
}
