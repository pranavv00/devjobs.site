/**
 * A landing page links to its RSS feed only when the feed has something in it.
 *
 * Feeds leave out listings from sources that do not allow republishing (canSyndicate). A page
 * whose listings all come from such sources has a valid but empty feed, and used to advertise it
 * anyway. See advertisesFeed in src/shared/hub-registry.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Metadata } from 'next';
import { hubMetadata } from '../src/components/hubs/hub-meta';
import { feedItems, feedPages, findFeedPage } from '../src/shared/hub-feed';
import { llmsTxt } from '../src/shared/hub-llms';
import { advertisesFeed, feedPath, hasFeed, hubRegistry, type HubPage } from '../src/shared/hubs';
import { canSyndicate } from '../src/shared/sources';

/** The page's own feed in its `<link rel="alternate">` list, if it announces one. */
function announcedFeed(page: HubPage): string | undefined {
  const types = (hubMetadata(page) as Metadata).alternates?.types as
    Record<string, { url: string }[]> | undefined;
  return types?.['application/rss+xml']
    ?.map((entry) => entry.url)
    .find((url) => url !== '/feed.xml');
}

/** A real landing page with its listings swapped, so the rule is tested on both kinds of page. */
function withJobs(page: HubPage, jobs: HubPage['jobs']): HubPage {
  return { ...page, jobs, count: jobs.length };
}

const landing = feedPages().find((page) => page.jobs.some(canSyndicate))!;
const open = landing.jobs.find(canSyndicate)!;
const restricted = { ...open, source: 'Himalayas' };

test('a page whose listings cannot be syndicated does not advertise its empty feed', () => {
  const page = withJobs(landing, [restricted, { ...restricted, slug: `${restricted.slug}-2` }]);
  assert.equal(feedItems(page).length, 0);
  assert.equal(advertisesFeed(page), false);
  assert.equal(announcedFeed(page), undefined);
  // The feed URL itself is still a feed page: existing subscribers must not start getting 404s.
  assert.equal(hasFeed(page), true);
});

test('one listing that can be syndicated is enough to advertise the feed', () => {
  const page = withJobs(landing, [restricted, open]);
  assert.equal(feedItems(page).length, 1);
  assert.equal(advertisesFeed(page), true);
  assert.equal(announcedFeed(page), feedPath(page));
});

test('pages without a feed never advertise one', () => {
  const noindex = { ...landing, indexable: false };
  assert.equal(advertisesFeed(noindex), false);
  assert.equal(announcedFeed(noindex), undefined);
  for (const page of hubRegistry().pages.values())
    if (!hasFeed(page)) assert.equal(advertisesFeed(page), false, page.path);
});

test('on the live catalog: every advertised feed has items, and every feed URL still resolves', () => {
  const pages = feedPages();
  assert.ok(pages.length > 0);
  for (const page of pages) {
    assert.equal(advertisesFeed(page), feedItems(page).length > 0, page.path);
    assert.equal(announcedFeed(page), advertisesFeed(page) ? feedPath(page) : undefined, page.path);
    assert.equal(findFeedPage(`/feeds${page.path}.xml`), page, page.path);
  }
});

test('llms.txt gives a page feed that has items as its example', () => {
  const example = /per-page feeds such as (\S+)/.exec(llmsTxt())?.[1];
  assert.ok(example, 'llms.txt names an example feed');
  const page = feedPages().find((candidate) => example.endsWith(feedPath(candidate)));
  assert.ok(page, `${example} is a page feed`);
  assert.ok(feedItems(page).length > 0, `${example} has items`);
});
