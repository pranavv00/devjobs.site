/**
 * RSS feeds for indexable single-facet landing pages, built with the site's `rssFeed` (which
 * applies the syndication rule: Himalayas and Remotive listings are never syndicated). Server only.
 */
import { loadJobs } from './catalog';
import { SITE_URL, absoluteUrl, escapeXml, rssFeed } from './seo';
import { canSyndicate } from './sources';
import { FEED_ITEMS } from './hub-config';
import { pageNames } from './hub-copy';
import { feedPath, findHub, hasFeed, hubRegistry, type HubPage } from './hub-registry';

/** Landing pages that carry a feed. */
export function feedPages(): HubPage[] {
  return hubRegistry().landings.filter(hasFeed);
}
/** "/feeds/remote-jobs/react.xml" → the landing page, if it has a feed. */
export function findFeedPage(path: string): HubPage | undefined {
  const match = /^\/feeds(\/remote-jobs\/.+)\.xml$/.exec(path);
  const page = match ? findHub(match[1]) : undefined;
  return page && hasFeed(page) ? page : undefined;
}
/** Syndicatable listings of a page, newest first. */
export function feedItems(page: HubPage) {
  return page.jobs
    .filter(canSyndicate)
    .sort((a, b) => Date.parse(b.posted_at) - Date.parse(a.posted_at))
    .slice(0, FEED_ITEMS);
}
export async function feedXml(page: HubPage): Promise<string> {
  const xml = rssFeed(await loadJobs(feedItems(page)));
  // rssFeed writes the site-wide channel head; give the channel this page's title, link and self.
  const title = `DevJobs — ${pageNames(page).h1}`;
  return xml
    .replace(
      '<title>DevJobs — Remote developer jobs</title>',
      () => `<title>${escapeXml(title)}</title>`,
    )
    .replace(`<link>${SITE_URL}/</link>`, () => `<link>${escapeXml(absoluteUrl(page.path))}</link>`)
    .replace(
      `href="${SITE_URL}/feed.xml"`,
      () => `href="${escapeXml(absoluteUrl(feedPath(page)))}"`,
    );
}
