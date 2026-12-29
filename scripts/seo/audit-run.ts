/**
 * The SEO audit gate (`npm run seo:audit`): checks a production server of the built site the way a
 * search engine sees it, and fails when a page or machine file is broken. See docs/SEO-AUTOPILOT.md.
 *
 * Nothing here knows the site's page list. Page types come from URL shape (sitemap.ts#pageType)
 * and page signals (canonical, robots, JSON-LD), so the same gate works for one plain sitemap or a
 * sitemap index with hundreds of landing pages.
 *
 * Exit codes: 0 no errors (warnings allowed unless --strict), 1 errors found, 2 usage or setup
 * problem (bad flags, no build, server would not start).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  CANONICAL_ORIGIN,
  checkFeed,
  checkJobPostings,
  checkOpenApi,
  checkPageBasics,
  checkRobotsTxt,
  checkSitemapDuplicates,
  checkSitemapFile,
  checkSitemapPage,
  checkUniqueness,
  llmsTxtLinks,
  sameUrl,
  sampleJobUrls,
  taxonomyCoverage,
  type Finding,
  type TaxonomyJob,
} from './audit-checks';
import {
  attribute,
  hasType,
  isNoindex,
  jsonLdNodes,
  parsePage,
  type PageFacts,
} from './audit-html';
import { renderMarkdown, renderText, type AuditReport } from './audit-report';
import { isAllowed, parseRobots, type ParsedRobots } from './audit-robots';
import { pageType, type SitemapEntry } from './sitemap';

export const AUDIT_USER_AGENT = 'DevJobsSeoAudit/1.0 (+https://www.devjobs.site/)';
export const DEFAULT_PORT = 3220;

export interface AuditOptions {
  baseUrl: string;
  full: boolean;
  strict: boolean;
  newest: number;
  hashed: number;
  crawlDepth: number;
  crawlLimit: number;
  concurrency: number;
  reportPath: string;
  summaryPath: string | null;
  now: number;
  log: (line: string) => void;
}

/** What the audit needs from the job catalog; tests substitute a fixture. */
export interface AuditCatalog {
  expectedNoindex?: ReadonlySet<string>;
  listing(slug: string): { source: string; indexable: boolean; reason?: string } | undefined;
  examples: { duplicate?: string; nonEngineering?: string; nonSyndicatable?: string };
  canSyndicate(source: string): boolean;
  taxonomy?: { jobs: TaxonomyJob[]; skillLabels: Set<string>; isMapped: (tag: string) => boolean };
}

/** The real catalog from src/generated (requires `npm run data`). */
export async function loadCatalog(): Promise<AuditCatalog> {
  const [catalog, indexability, sources, taxonomy, vocabulary, hubs] = await Promise.all([
    import('../../src/shared/catalog'),
    import('../../src/shared/indexability'),
    import('../../src/shared/sources'),
    import('../../src/shared/taxonomy'),
    import('../../src/shared/vocabulary'),
    import('../../src/shared/hub-registry'),
  ]);
  const all = catalog.getAllJobs();
  const bySlug = new Map(all.map((job) => [job.slug, job]));
  const live = catalog.getActiveJobs({ includeDuplicates: true });
  const reason = (job: (typeof all)[number]) =>
    job.archived
      ? 'expired'
      : job.duplicateOf
        ? `duplicate of ${job.duplicateOf}`
        : !sources.canSyndicate(job)
          ? `source ${job.source} does not allow republishing`
          : `role "${job.role ?? 'none'}" is not an engineering role`;
  return {
    expectedNoindex: new Set([
      '/matches',
      '/saved',
      ...catalog
        .getActiveJobs()
        .filter((job) => !indexability.isIndexableJobPage(job))
        .map((job) => `/jobs/${job.slug}`),
      ...hubs
        .allHubPages()
        .filter((page) => !page.indexable)
        .map((page) => page.path),
    ]),
    listing(slug) {
      const job = bySlug.get(slug);
      if (!job) return undefined;
      // The job page's own rule (also excludes sources that forbid republishing).
      const indexable = indexability.isIndexableJobPage(job);
      return { source: job.source, indexable, ...(indexable ? {} : { reason: reason(job) }) };
    },
    examples: {
      duplicate: live.find((job) => job.duplicateOf)?.slug,
      nonEngineering: live.find(
        (job) => !job.duplicateOf && !vocabulary.isEngineeringRole(job.role),
      )?.slug,
      // An otherwise indexable listing from a source that forbids republishing (e.g. Himalayas).
      nonSyndicatable: live.find(
        (job) => indexability.isIndexableJob(job) && !sources.canSyndicate(job),
      )?.slug,
    },
    canSyndicate: (source) => sources.canSyndicate({ source }),
    taxonomy: {
      jobs: catalog.getActiveJobs(),
      skillLabels: new Set(Object.values(vocabulary.TECH_LABELS).map((l) => l.toLowerCase())),
      isMapped: (tag) => taxonomy.techsInTag(tag).length > 0,
    },
  };
}

interface Fetched {
  url: string;
  status: number;
  location: string | null;
  contentType: string | null;
  xRobotsTag: string | null;
  body: string;
  error?: string;
}

/** Map a URL in canonical space (https://www.devjobs.site/…) to the server being audited. */
function localUrl(url: string, base: string): string {
  const parsed = new URL(url);
  if (parsed.origin === CANONICAL_ORIGIN || parsed.hostname === 'devjobs.site')
    return new URL(`${parsed.pathname}${parsed.search}`, base).href;
  return url;
}

/** Internal links, normalised into canonical space; external and non-page links return null. */
export function internalUrl(href: string, pageUrl: string, base: string): string | null {
  if (/^(mailto|tel|javascript|data):/i.test(href) || href.startsWith('#')) return null;
  let url: URL;
  try {
    url = new URL(href, pageUrl);
  } catch {
    return null;
  }
  const baseOrigin = new URL(base).origin;
  if (![CANONICAL_ORIGIN, baseOrigin, 'https://devjobs.site'].includes(url.origin)) return null;
  if (url.pathname.startsWith('/_next/') || url.pathname.startsWith('/cdn-cgi/')) return null;
  if (/\.(png|jpe?g|gif|svg|webp|avif|ico|css|js|woff2?|txt|pdf|zip)$/i.test(url.pathname))
    return null;
  url.hash = '';
  return new URL(`${url.pathname}${url.search}`, CANONICAL_ORIGIN).href;
}

async function pool<T, R>(items: T[], size: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await task(items[index]);
      }
    }),
  );
  return results;
}

export async function runAudit(
  options: AuditOptions,
  catalog: AuditCatalog | null,
): Promise<AuditReport> {
  const started = Date.now();
  const timings: Record<string, number> = {};
  const findings: Finding[] = [];
  const add = (...items: Finding[]) => findings.push(...items);
  const base = options.baseUrl.replace(/\/?$/, '/');
  const cache = new Map<string, Promise<Fetched>>();
  const stats: AuditReport['stats'] = {
    pagesChecked: 0,
    jobPagesChecked: 0,
    jobPagesInSitemap: 0,
    jobPostings: 0,
    timings,
  };
  let phase = Date.now();
  const lap = (name: string) => {
    timings[name] = Date.now() - phase;
    phase = Date.now();
  };

  async function fetchOnce(url: string): Promise<Fetched> {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(localUrl(url, base), {
          redirect: 'manual',
          headers: { 'User-Agent': AUDIT_USER_AGENT, Accept: 'text/html,application/xml,*/*' },
          signal: AbortSignal.timeout(60_000),
        });
        return {
          url,
          status: response.status,
          location: response.headers.get('location'),
          contentType: response.headers.get('content-type'),
          xRobotsTag: response.headers.get('x-robots-tag'),
          body: await response.text(),
        };
      } catch (error) {
        if (attempt >= 2)
          return {
            url,
            status: 0,
            location: null,
            contentType: null,
            xRobotsTag: null,
            body: '',
            error: error instanceof Error ? error.message : String(error),
          };
      }
    }
  }
  const get = (url: string) => {
    let pending = cache.get(url);
    if (!pending) cache.set(url, (pending = fetchOnce(url)));
    return pending;
  };
  const isHtml = (page: Fetched) => /text\/html/i.test(page.contentType ?? '');
  const factsCache = new Map<string, PageFacts>();
  const factsOf = (page: Fetched) => {
    if (page.status !== 200 || !isHtml(page)) return null;
    let facts = factsCache.get(page.url);
    if (!facts) factsCache.set(page.url, (facts = parsePage(page.body)));
    return facts;
  };
  const slugOf = (url: string) =>
    pageType(url) === 'job' ? decodeURIComponent(new URL(url).pathname.split('/')[2]) : undefined;

  // robots.txt first: the crawl obeys it.
  const robotsUrl = `${CANONICAL_ORIGIN}/robots.txt`;
  const sitemapUrl = `${CANONICAL_ORIGIN}/sitemap.xml`;
  const robotsPage = await get(robotsUrl);
  let robots: ParsedRobots | null = null;
  if (robotsPage.status !== 200)
    add({
      level: 'error',
      check: 'robots.status',
      message: `robots.txt returns ${robotsPage.status || robotsPage.error}`,
      url: robotsUrl,
    });
  else robots = parseRobots(robotsPage.body);

  // 1. Sitemap hygiene.
  const files: { url: string; entries: SitemapEntry[] }[] = [];
  const root = await get(sitemapUrl);
  let shape: 'urlset' | 'index' | null = null;
  if (root.status !== 200) {
    add({
      level: 'error',
      check: 'sitemap.status',
      message: `Sitemap returns ${root.status || root.error}`,
      url: sitemapUrl,
    });
  } else {
    const result = checkSitemapFile(sitemapUrl, root.body, { now: options.now });
    add(...result.findings);
    shape = result.kind;
    if (result.kind === 'urlset') files.push({ url: sitemapUrl, entries: result.entries });
    if (result.kind === 'index') {
      for (const child of result.entries) {
        const page = await get(child.loc);
        if (page.status !== 200) {
          add({
            level: 'error',
            check: 'sitemap.status',
            message: `Child sitemap returns ${page.status || page.error}`,
            url: child.loc,
          });
          continue;
        }
        const childResult = checkSitemapFile(child.loc, page.body, {
          now: options.now,
          child: true,
        });
        add(...childResult.findings);
        if (childResult.kind === 'urlset')
          files.push({ url: child.loc, entries: childResult.entries });
      }
    }
  }
  add(...checkSitemapDuplicates(files));
  const entries = [...new Map(files.flatMap((f) => f.entries).map((e) => [e.loc, e])).values()];
  const inSitemap = new Set(entries.map((entry) => entry.loc));
  const jobEntries = entries.filter((entry) => pageType(entry.loc) === 'job');
  const otherEntries = entries.filter((entry) => pageType(entry.loc) !== 'job');
  stats.jobPagesInSitemap = jobEntries.length;
  if (shape)
    stats.sitemap = {
      shape,
      files: shape === 'index' ? files.length + 1 : 1,
      urls: entries.length,
      jobUrls: jobEntries.length,
      otherUrls: otherEntries.length,
    };
  lap('sitemap');

  // Every listed job page against the catalog's indexability rule (no fetching needed).
  if (catalog) {
    const unknown: string[] = [];
    const notIndexable = new Map<string, string[]>();
    for (const entry of jobEntries) {
      const listing = catalog.listing(slugOf(entry.loc)!);
      if (!listing) unknown.push(entry.loc);
      else if (!listing.indexable) {
        const key = listing.reason?.startsWith('duplicate')
          ? 'duplicate listing'
          : (listing.reason ?? 'not indexable');
        const reason = key.startsWith('role') ? 'non-engineering role' : key;
        notIndexable.set(reason, [...(notIndexable.get(reason) ?? []), entry.loc]);
      }
    }
    for (const [reason, urls] of notIndexable)
      add({
        level: 'error',
        check: 'sitemap.non-indexable-job',
        message: `Sitemap lists ${urls.length} job page(s) that isIndexableJobPage rejects (${reason}), e.g. ${urls.slice(0, 3).join(', ')}`,
      });
    if (unknown.length)
      add({
        level: 'warning',
        check: 'sitemap.unknown-job',
        message: `${unknown.length} sitemap job URL(s) are not in this build's catalog (stale slug?), e.g. ${unknown.slice(0, 3).join(', ')}`,
      });
  }

  // 2. Sitemap pages: every non-job URL plus a deterministic sample of job pages.
  const sampledJobs = sampleJobUrls(
    jobEntries,
    { newest: options.newest, hashed: options.hashed, full: options.full },
    (value) => createHash('sha1').update(value).digest('hex'),
  );
  const pageUrls = [...otherEntries.map((entry) => entry.loc), ...sampledJobs];
  const records: { url: string; facts: PageFacts | null; job: boolean }[] = [];
  await pool(pageUrls, options.concurrency, async (url) => {
    const page = await get(url);
    if (page.error) {
      add({ level: 'error', check: 'page.status', message: `Request failed: ${page.error}`, url });
      return;
    }
    const facts = factsOf(page);
    const job = pageType(url) === 'job';
    add(...checkSitemapPage(url, facts, page));
    records.push({ url, facts, job });
    if (!facts) return;
    const slug = slugOf(url);
    const listing = slug && catalog ? catalog.listing(slug) : undefined;
    const postings = checkJobPostings(facts, {
      url,
      now: options.now,
      noindex: isNoindex(facts, page.xRobotsTag),
      source: listing?.source,
      ...(catalog ? { canSyndicate: catalog.canSyndicate } : {}),
    });
    add(...postings);
    if (
      facts.jsonLd.some((b) => b.ok && jsonLdNodes(b.value).some((n) => hasType(n, 'JobPosting')))
    )
      stats.jobPostings++;
  });
  stats.pagesChecked = records.length;
  stats.jobPagesChecked = records.filter((r) => r.job).length;
  add(
    ...checkUniqueness(
      records
        .filter((r) => r.facts)
        .map((r) => ({
          url: r.url,
          title: r.facts!.title,
          description: r.facts!.description,
          job: r.job,
        })),
    ),
  );
  // Social images resolve (checked once per distinct URL).
  const images = new Map<string, string>();
  for (const record of records) {
    const image = record.facts?.og['og:image'];
    if (image && !images.has(image)) images.set(image, record.url);
  }
  for (const [image, url] of images) {
    if (!/^https?:/.test(image) || new URL(image).origin !== CANONICAL_ORIGIN) continue;
    const response = await get(image);
    if (response.status !== 200 || !/^image\//.test(response.contentType ?? ''))
      add({
        level: 'error',
        check: 'page.og-image',
        message: `og:image ${image} returns ${response.status} ${response.contentType ?? ''}`,
        url,
      });
  }
  lap('pages');

  // 3. Things that must not be indexable.
  const mustNotIndex: { label: string; url: string }[] = [
    { label: 'Filtered search', url: `${CANONICAL_ORIGIN}/jobs?q=engineer&salary=1` },
  ];
  if (catalog?.examples.duplicate)
    mustNotIndex.push({
      label: 'Duplicate listing',
      url: `${CANONICAL_ORIGIN}/jobs/${catalog.examples.duplicate}`,
    });
  else
    add({
      level: 'info',
      check: 'noindex.examples',
      message: 'No duplicate listing in this build to test',
    });
  if (catalog?.examples.nonEngineering)
    mustNotIndex.push({
      label: 'Non-engineering listing',
      url: `${CANONICAL_ORIGIN}/jobs/${catalog.examples.nonEngineering}`,
    });
  else
    add({
      level: 'info',
      check: 'noindex.examples',
      message: 'No non-engineering listing in this build to test',
    });
  if (catalog?.examples.nonSyndicatable)
    mustNotIndex.push({
      label: 'Listing from a source that forbids republishing',
      url: `${CANONICAL_ORIGIN}/jobs/${catalog.examples.nonSyndicatable}`,
    });
  else
    add({
      level: 'info',
      check: 'noindex.examples',
      message: 'No listing from a source that forbids republishing in this build to test',
    });
  for (const { label, url } of mustNotIndex) {
    const page = await get(url);
    const facts = factsOf(page);
    if (!facts) {
      add({
        level: 'error',
        check: 'noindex.status',
        message: `${label} returns ${page.status || page.error}`,
        url,
      });
      continue;
    }
    const noindex = isNoindex(facts, page.xRobotsTag);
    const canonicalised = facts.canonical.length === 1 && !sameUrl(facts.canonical[0], url);
    if (!noindex && !canonicalised)
      add({
        level: 'error',
        check: 'noindex.indexable',
        message: `${label} is indexable: neither noindex nor canonicalised elsewhere`,
        url,
      });
    if (inSitemap.has(url))
      add({
        level: 'error',
        check: 'noindex.sitemap',
        message: `${label} is listed in the sitemap`,
        url,
      });
    if (
      noindex &&
      facts.jsonLd.some((b) => b.ok && jsonLdNodes(b.value).some((n) => hasType(n, 'JobPosting')))
    )
      add({
        level: 'error',
        check: 'jobposting.noindex',
        message: `${label} carries JobPosting markup`,
        url,
      });
  }
  lap('noindex');

  // 4. The inverse check: crawl internal links from the home page and landing pages.
  const home = `${CANONICAL_ORIGIN}/`;
  const seeds = [home, ...otherEntries.map((e) => e.loc).filter((u) => u !== home)];
  const depth = new Map<string, number>(seeds.map((url) => [url, 0]));
  const referrers = new Map<string, Set<string>>();
  const indexablePage = new Map<string, boolean>();
  let skippedByRobots = 0;
  let limitReached = false;
  let frontier = [...seeds];
  for (let level = 0; frontier.length && level <= options.crawlDepth; level++) {
    const next: string[] = [];
    await pool(frontier, options.concurrency, async (url) => {
      const page = await get(url);
      const facts = factsOf(page);
      const indexable = Boolean(
        facts &&
        !isNoindex(facts, page.xRobotsTag) &&
        facts.canonical.length === 1 &&
        sameUrl(facts.canonical[0], url),
      );
      indexablePage.set(url, indexable);
      // Expand non-job HTML pages only: job pages link sideways to other jobs indefinitely.
      if (!facts || pageType(url) === 'job' || level === options.crawlDepth) return;
      for (const href of facts.links) {
        const target = internalUrl(href, url, base);
        if (!target || target === url) continue;
        const parsed = new URL(target);
        if (robots && !isAllowed(robots, 'Googlebot', `${parsed.pathname}${parsed.search}`)) {
          skippedByRobots++;
          continue;
        }
        if (!referrers.has(target)) referrers.set(target, new Set());
        referrers.get(target)!.add(url);
        if (depth.has(target)) continue;
        if (depth.size >= options.crawlLimit) {
          limitReached = true;
          continue;
        }
        depth.set(target, level + 1);
        next.push(target);
      }
    });
    frontier = next;
  }
  const broken = new Map<string, string[]>();
  let intentionalNoindex = 0;
  for (const [target, from] of referrers) {
    if (!depth.has(target)) continue;
    const page = await get(target);
    const sources = [...from];
    const fromIndexable = sources.filter((source) => indexablePage.get(source));
    if (page.status === 0 || page.status >= 400) {
      broken.set(target, sources);
      continue;
    }
    if (page.status >= 300 && page.status < 400) {
      if (fromIndexable.length)
        add({
          level: 'warning',
          check: 'links.redirect',
          message: `Linked from ${fromIndexable.length} indexable page(s) but redirects to ${page.location}, e.g. from ${fromIndexable[0]}`,
          url: target,
        });
      continue;
    }
    const facts = factsOf(page);
    if (!facts) continue;
    const noindex = isNoindex(facts, page.xRobotsTag);
    const expected = catalog?.expectedNoindex?.has(target.slice(CANONICAL_ORIGIN.length));
    if (expected && !noindex)
      add({
        level: 'error',
        check: 'noindex.indexable',
        message: 'Linked page is missing its required noindex directive',
        url: target,
      });
    if (expected && noindex && fromIndexable.length) intentionalNoindex++;
    if (!expected && noindex && fromIndexable.length)
      add({
        level: 'warning',
        check: 'links.noindex',
        message: `noindex page linked from ${fromIndexable.length} indexable page(s), e.g. ${fromIndexable[0]}`,
        url: target,
      });
    const canonicalSelf = facts.canonical.length === 1 && sameUrl(facts.canonical[0], target);
    if (!noindex && canonicalSelf && pageType(target) !== 'job' && !inSitemap.has(target)) {
      add({
        level: 'error',
        check: 'links.missing-from-sitemap',
        message: `Indexable page found by crawling (from ${sources[0]}) is not in the sitemap`,
        url: target,
      });
      add(...checkPageBasics(target, facts).filter((f) => f.level === 'error'));
    }
  }
  for (const [target, sources] of broken) {
    const page = await get(target);
    add({
      level: 'error',
      check: 'links.broken',
      message: `Broken internal link (${page.status || page.error}) from ${sources.length} page(s), e.g. ${sources[0]}`,
      url: target,
    });
  }
  stats.crawl = { seeds: seeds.length, fetched: depth.size, skippedByRobots, limitReached };
  if (intentionalNoindex)
    add({
      level: 'info',
      check: 'links.expected-noindex',
      message: `${intentionalNoindex} linked pages match the catalog's noindex policy`,
    });
  if (limitReached)
    add({
      level: 'warning',
      check: 'links.limit',
      message: `Crawl stopped at ${options.crawlLimit} URLs; raise --crawl-limit for a complete check`,
    });
  lap('crawl');

  // 5. Machine files.
  if (robots)
    add(
      ...checkRobotsTxt(robotsPage.body, {
        sitemapUrl,
        sitemapUrls: [
          ...files.filter((file) => file.url !== sitemapUrl).map((file) => file.url),
          ...entries.map((e) => e.loc),
        ],
      }),
    );
  const llms = await get(`${CANONICAL_ORIGIN}/llms.txt`);
  if (llms.status === 200) {
    const links = llmsTxtLinks(llms.body, CANONICAL_ORIGIN).filter((link) =>
      internalUrl(link, CANONICAL_ORIGIN, base),
    );
    if (!/^text\/plain\b/i.test(llms.contentType ?? '') || !links.length)
      add({
        level: 'error',
        check: 'llms.format',
        message: 'Expected plain text with internal links',
        url: llms.url,
      });
    await pool(links, options.concurrency, async (link) => {
      const target = internalUrl(link, CANONICAL_ORIGIN, base)!;
      const page = await get(target);
      if (page.status === 0 || page.status >= 400)
        add({
          level: 'error',
          check: 'llms.dead-link',
          message: `llms.txt links to a ${page.status || page.error} page`,
          url: target,
        });
      else if (page.status >= 300)
        add({
          level: 'warning',
          check: 'llms.redirect',
          message: `llms.txt links to a redirect (${page.location})`,
          url: target,
        });
      else if (
        target.endsWith('.md') &&
        (!/^text\/markdown\b/i.test(page.contentType ?? '') || !page.body.trim())
      )
        add({
          level: 'error',
          check: 'llms.markdown',
          message: 'Expected a non-empty Markdown document',
          url: target,
        });
    });
  } else
    add({
      level: llms.status === 404 ? 'info' : 'error',
      check: 'llms.absent',
      message: `/llms.txt not present (${llms.status})`,
    });
  const feedUrls = new Set([`${CANONICAL_ORIGIN}/feed.xml`]);
  const homeFacts = factsOf(await get(home));
  if (homeFacts) {
    const homePage = await get(home);
    for (const [tag] of homePage.body.matchAll(/<link\s[^>]*>/gi)) {
      const type = attribute(tag, 'type') ?? '';
      const href = attribute(tag, 'href');
      if (href && /application\/(rss|atom)\+xml/.test(type)) {
        const target = internalUrl(href, home, base);
        if (target) feedUrls.add(target);
      }
    }
  }
  for (const feedUrl of feedUrls) {
    const feed = await get(feedUrl);
    if (feed.status !== 200) {
      add({
        level: 'error',
        check: 'feed.status',
        message: `Feed returns ${feed.status || feed.error}`,
        url: feedUrl,
      });
      continue;
    }
    add(
      ...checkFeed(feedUrl, feed.body, {
        maxItems: 100,
        ...(catalog
          ? {
              sourceOf: (link: string) => {
                const slug = pageType(link) === 'job' ? slugOf(link) : undefined;
                return slug ? catalog.listing(slug)?.source : undefined;
              },
              canSyndicate: catalog.canSyndicate,
            }
          : {}),
      }).findings,
    );
  }
  const openapiUrl = `${CANONICAL_ORIGIN}/api/openapi.json`;
  const openapi = await get(openapiUrl);
  if (openapi.status !== 200)
    add({
      level: 'error',
      check: 'openapi.status',
      message: `Returns ${openapi.status || openapi.error}`,
      url: openapiUrl,
    });
  else add(...checkOpenApi(openapiUrl, openapi.body));
  for (const url of [
    openapiUrl,
    `${CANONICAL_ORIGIN}/api/jobs?limit=100`,
    `${CANONICAL_ORIGIN}/matches/jobs.json`,
    `${CANONICAL_ORIGIN}/saved/open-jobs.json`,
  ]) {
    const page = await get(url);
    if (page.status === 200 && !/noindex/i.test(page.xRobotsTag ?? ''))
      add({
        level: 'error',
        check: 'api.noindex',
        message: 'Machine-readable JSON is served without X-Robots-Tag: noindex',
        url,
      });
  }
  const api = await get(`${CANONICAL_ORIGIN}/api/jobs?limit=100`);
  if (api.status !== 200)
    add({
      level: 'error',
      check: 'api.status',
      message: `/api/jobs returns ${api.status || api.error}`,
    });
  else if (catalog) {
    try {
      const body = JSON.parse(api.body) as { jobs?: { source?: string; url?: string }[] };
      const restricted = (body.jobs ?? []).filter(
        (job) => job.source && !catalog.canSyndicate(job.source),
      );
      if (restricted.length)
        add({
          level: 'error',
          check: 'api.syndication',
          message: `/api/jobs returns ${restricted.length} listing(s) from sources that forbid redistribution`,
        });
    } catch (error) {
      add({
        level: 'error',
        check: 'api.parse',
        message: `/api/jobs is not JSON: ${error instanceof Error ? error.message : error}`,
      });
    }
  }
  lap('machine-files');

  // 6. Taxonomy coverage (informational).
  if (catalog?.taxonomy) {
    stats.taxonomy = taxonomyCoverage(catalog.taxonomy.jobs, {
      skillLabels: catalog.taxonomy.skillLabels,
      isMapped: catalog.taxonomy.isMapped,
    });
  }

  const counts = {
    error: findings.filter((f) => f.level === 'error').length,
    warning: findings.filter((f) => f.level === 'warning').length,
    info: findings.filter((f) => f.level === 'info').length,
  };
  const failed = counts.error > 0 || (options.strict && counts.warning > 0);
  return {
    baseUrl: options.baseUrl,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    options: {
      full: options.full,
      strict: options.strict,
      crawlDepth: options.crawlDepth,
      catalog: Boolean(catalog),
    },
    outcome: failed ? 'fail' : counts.warning ? 'pass-with-warnings' : 'pass',
    exitCode: failed ? 1 : 0,
    counts,
    stats,
    findings,
  };
}

const USAGE = `Usage: npm run seo:audit -- [options]

Checks a production build the way search engines see it. Without --base-url it starts
\`next start\` on --port (the site must be built first: npm run build).

  --base-url <url>     Audit a running server instead of starting one
  --port <n>           Port for the server it starts (default ${DEFAULT_PORT})
  --full               Check every job page in the sitemap (default: newest 150 + 150 by hash)
  --strict             Warnings also fail the run
  --report <file>      JSON report (default .seo-state/seo-audit.json)
  --crawl-depth <n>    Link-crawl depth from the home and landing pages (default 3)
  --crawl-limit <n>    Most URLs the crawl visits (default 15000)
  --concurrency <n>    Parallel requests (default 8)
  --no-catalog         Do not cross-check against this checkout's job data
  -h, --help           Show this help

Exit codes: 0 no errors (warnings allowed unless --strict), 1 errors, 2 usage or setup problem.
Writes a Markdown summary to $GITHUB_STEP_SUMMARY when set.`;

class UsageError extends Error {}

function positive(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw new UsageError(`${name} must be a non-negative integer`);
  return Number(raw);
}

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(true));
  });
}

/** Same name as CATALOG_CLOCK_ENV in src/shared/catalog.ts (not imported: it loads the job index). */
export const CATALOG_CLOCK_ENV = 'DEVJOBS_CATALOG_CLOCK';

/**
 * When the build prerendered its pages: Next writes .next/prerender-manifest.json after the last
 * one. The audit pins the catalog of the server it starts (and its own) to this time, so pages
 * rendered on demand judge listings open or closed exactly as the prerendered sitemaps and landing
 * pages did. Otherwise a listing that ages out between build and audit (a few a day cross the
 * 30-day limit in any given minute window) makes the gate fail on a combination or company page
 * that now 404s, or a sitemap job page that is now noindex, with nothing wrong in the data.
 */
/**
 * The time the job index was generated. The build's own catalog clock is this time (see
 * src/shared/catalog.ts#catalogNow), so it is the exact clock every prerendered page used.
 */
export function indexClock(indexFile = join('src', 'generated', 'job-index.json')): number | null {
  try {
    const { generatedAt } = JSON.parse(readFileSync(indexFile, 'utf8')) as { generatedAt?: string };
    const time = Date.parse(generatedAt ?? '');
    return Number.isFinite(time) ? time : null;
  } catch {
    return null;
  }
}
export function buildClock(nextDir = '.next'): number | null {
  try {
    return statSync(join(nextDir, 'prerender-manifest.json')).mtimeMs;
  } catch {
    return null;
  }
}

/** Start `next start` on 127.0.0.1:port and wait until it answers. */
async function startServer(
  port: number,
  log: (line: string) => void,
  extraEnv: Record<string, string> = {},
): Promise<ChildProcess> {
  if (!existsSync(join('.next', 'BUILD_ID')))
    throw new UsageError('No production build found (.next/BUILD_ID). Run `npm run build` first.');
  if (!(await portFree(port)))
    throw new UsageError(`Port ${port} is already in use; pass --port or --base-url.`);
  const bin = join('node_modules', '.bin', process.platform === 'win32' ? 'next.cmd' : 'next');
  const child = spawn(bin, ['start', '--port', String(port), '--hostname', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    env: { ...process.env, ...extraEnv, NODE_ENV: 'production' },
  });
  let output = '';
  child.stdout?.on('data', (chunk) => (output += chunk));
  child.stderr?.on('data', (chunk) => (output += chunk));
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/robots.txt`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (response.ok) {
        log(`Started next start on http://127.0.0.1:${port}`);
        return child;
      }
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  stopServer(child);
  throw new UsageError(`next start did not become ready on port ${port}:\n${output.slice(-2000)}`);
}

function stopServer(child: ChildProcess) {
  if (child.exitCode !== null || !child.pid) return;
  try {
    // The whole process group: next start may fork workers.
    if (process.platform !== 'win32') process.kill(-child.pid, 'SIGTERM');
    else child.kill('SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
}

export async function main(
  argv: string[],
  env: Record<string, string | undefined>,
  log: (line: string) => void = (line) => console.log(line),
): Promise<number> {
  let server: ChildProcess | undefined;
  const stop = () => server && stopServer(server);
  process.once('SIGINT', () => {
    stop();
    process.exit(130);
  });
  try {
    const { values } = (() => {
      try {
        return parseArgs({
          args: argv,
          strict: true,
          allowPositionals: false,
          options: {
            'base-url': { type: 'string' },
            port: { type: 'string' },
            full: { type: 'boolean' },
            strict: { type: 'boolean' },
            report: { type: 'string' },
            'crawl-depth': { type: 'string' },
            'crawl-limit': { type: 'string' },
            concurrency: { type: 'string' },
            'no-catalog': { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
          },
        });
      } catch (error) {
        throw new UsageError(`${error instanceof Error ? error.message : error}\n\n${USAGE}`);
      }
    })();
    if (values.help) {
      log(USAGE);
      return 0;
    }
    let baseUrl = values['base-url'];
    let clock: number | null = null;
    if (baseUrl) {
      try {
        baseUrl = new URL(baseUrl).href;
      } catch {
        throw new UsageError(`--base-url must be a URL (got "${baseUrl}")`);
      }
    } else {
      const port = positive('--port', values.port, DEFAULT_PORT);
      clock = indexClock() ?? buildClock();
      if (clock !== null) {
        // The audit's own catalog (loadCatalog) reads the same variable.
        process.env[CATALOG_CLOCK_ENV] = String(Math.round(clock));
        log(`Listings judged open or closed as of the build: ${new Date(clock).toISOString()}`);
      }
      server = await startServer(
        port,
        log,
        clock === null ? {} : { [CATALOG_CLOCK_ENV]: String(Math.round(clock)) },
      );
      baseUrl = `http://127.0.0.1:${port}/`;
    }
    const reportPath = values.report ?? join('.seo-state', 'seo-audit.json');
    const options: AuditOptions = {
      baseUrl,
      full: Boolean(values.full),
      strict: Boolean(values.strict),
      newest: 150,
      hashed: 150,
      crawlDepth: positive('--crawl-depth', values['crawl-depth'], 3),
      crawlLimit: positive('--crawl-limit', values['crawl-limit'], 15000),
      concurrency: Math.max(1, positive('--concurrency', values.concurrency, 8)),
      reportPath,
      summaryPath: env.GITHUB_STEP_SUMMARY || null,
      // Pinned with the catalog: validThrough/lastmod checks use the same instant as the pages.
      now: clock ?? Date.now(),
      log,
    };
    const catalog = values['no-catalog'] ? null : await loadCatalog();
    log(`Auditing ${baseUrl} …`);
    const report = await runAudit(options, catalog);
    await mkdir(dirname(reportPath), { recursive: true });
    if (dirname(reportPath).endsWith('.seo-state'))
      await writeFile(join(dirname(reportPath), '.gitignore'), '*\n');
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    log(renderText(report));
    log(`\nJSON report: ${reportPath}`);
    if (options.summaryPath)
      await appendFile(options.summaryPath, renderMarkdown(report, reportPath));
    return report.exitCode;
  } catch (error) {
    if (error instanceof UsageError) {
      log(`seo:audit: ${error.message}`);
      return 2;
    }
    throw error;
  } finally {
    stop();
  }
}
