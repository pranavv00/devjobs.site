/**
 * RSS feeds for indexable single-facet landing pages, built with the site's `rssFeed` (which
 * applies the syndication rule: Himalayas and Remotive listings are never syndicated). Server only.
 */
import { loadJobs } from './catalog';
import { rssFeed } from './seo';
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
  return rssFeed(await loadJobs(feedItems(page)), {
    title: `DevJobs — ${pageNames(page).h1}`,
    path: page.path,
    self: feedPath(page),
  });
}
