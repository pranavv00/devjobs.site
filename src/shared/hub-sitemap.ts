/**
 * Sitemap index and child sitemaps, from the registry. Only indexable, canonical URLs; every
 * `lastmod` is a content date (the newest listing on a landing or company page, the posted or
 * updated date of a job). No priority or changefreq. Server only.
 */
import { getActiveJobs } from './catalog';
import { isIndexableJobPage } from './indexability';
import { absoluteUrl, escapeXml } from './seo';
import { SITEMAP_MAX_URLS } from './hub-config';
import { hubRegistry } from './hub-registry';

export interface SitemapUrl {
  path: string;
  lastmod?: string;
}
export interface Sitemap {
  name: string;
  urls: SitemapUrl[];
}

const iso = (value: string | null | undefined) => {
  if (!value) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
};
const newest = (values: (string | undefined)[]) =>
  values.reduce<string | undefined>(
    (best, value) => (value && (!best || value > best) ? value : best),
    undefined,
  );

/**
 * Static pages. `/` and `/jobs` list the newest listings, so their content date is the newest
 * listing; About, Privacy and Terms carry no data-derived date, so they get no lastmod rather than
 * an invented one.
 */
function staticUrls(): SitemapUrl[] {
  const registry = hubRegistry();
  const newestAll = newest(getActiveJobs().map((job) => iso(job.posted_at)));
  const salaryNewest = newest(registry.salaries.map((page) => iso(page.lastmod)));
  return [
    { path: '/', lastmod: newestAll },
    { path: '/jobs', lastmod: newestAll },
    { path: '/remote-jobs', lastmod: iso(registry.newest) },
    { path: '/companies', lastmod: iso(registry.newest) },
    ...(registry.salaries.length ? [{ path: '/salaries', lastmod: salaryNewest }] : []),
    { path: '/insights', lastmod: iso(registry.newest) },
    { path: '/about' },
    { path: '/privacy' },
    { path: '/terms' },
  ];
}

let memo: { key: unknown; sitemaps: Sitemap[] } | undefined;
/** All child sitemaps, in order: pages, companies, jobs-1…n (each ≤ SITEMAP_MAX_URLS URLs). */
export function sitemaps(): Sitemap[] {
  const registry = hubRegistry();
  if (memo?.key === registry) return memo.sitemaps;
  const landing = [...registry.landings, ...registry.combos, ...registry.salaries]
    .filter((page) => page.indexable)
    .map((page) => ({ path: page.path, lastmod: iso(page.lastmod) }));
  const companies = registry.companies
    .filter((page) => page.indexable)
    .map((page) => ({ path: page.path, lastmod: iso(page.lastmod) }));
  const jobs = getActiveJobs()
    .filter(isIndexableJobPage)
    .map((job) => ({ path: `/jobs/${job.slug}`, lastmod: iso(job.posted_at) }));
  const out: Sitemap[] = [
    ...chunk('pages', [...staticUrls(), ...landing]),
    ...chunk('companies', companies),
    ...chunk('jobs', jobs, true),
  ];
  memo = { key: registry, sitemaps: out };
  return out;
}
function chunk(name: string, urls: SitemapUrl[], numbered = false): Sitemap[] {
  if (urls.length <= SITEMAP_MAX_URLS && !numbered) return [{ name, urls }];
  const out: Sitemap[] = [];
  for (let i = 0; i < Math.max(urls.length, 1); i += SITEMAP_MAX_URLS)
    out.push({ name: `${name}-${out.length + 1}`, urls: urls.slice(i, i + SITEMAP_MAX_URLS) });
  return out;
}
export const sitemapPath = (name: string) => `/sitemaps/${name}.xml`;
export function findSitemap(file: string): Sitemap | undefined {
  return sitemaps().find((sitemap) => `${sitemap.name}.xml` === file);
}

const lastmodTag = (value?: string) => (value ? `<lastmod>${value}</lastmod>` : '');
export function sitemapIndexXml(): string {
  const entries = sitemaps()
    .map(
      (sitemap) =>
        `<sitemap><loc>${escapeXml(absoluteUrl(sitemapPath(sitemap.name)))}</loc>${lastmodTag(newest(sitemap.urls.map((url) => url.lastmod)))}</sitemap>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries}</sitemapindex>\n`;
}
export function sitemapXml(sitemap: Sitemap): string {
  const entries = sitemap.urls
    .map(
      (url) =>
        `<url><loc>${escapeXml(absoluteUrl(url.path))}</loc>${lastmodTag(url.lastmod)}</url>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}
export const XML_HEADERS = {
  'Content-Type': 'application/xml; charset=utf-8',
  'Cache-Control': 'public, max-age=300, s-maxage=3600',
};
