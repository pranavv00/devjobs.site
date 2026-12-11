/**
 * Sitemap reading: a plain <urlset> or a one-level <sitemapindex> whose children are urlsets.
 * Dependency-free on purpose; the sitemaps we read are machine-generated and well-formed.
 */
import { gunzipSync } from 'node:zlib';
import { SiteError, getText, type Runtime } from './runtime';

export interface SitemapEntry {
  loc: string;
  lastmod: string | null;
}

export type ParsedSitemap =
  { kind: 'urlset'; entries: SitemapEntry[] } | { kind: 'index'; sitemaps: SitemapEntry[] };

export interface LiveSitemap {
  shape: 'urlset' | 'index';
  /** Child sitemap URLs (index shape only). */
  children: string[];
  /** url → lastmod (null when the sitemap gives none). */
  urls: Map<string, string | null>;
  warnings: string[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXmlText(raw: string): string {
  const cdata = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  if (cdata) return cdata[1].trim();
  return raw
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity: string) => {
      const name = entity.toLowerCase();
      if (name.startsWith('#x')) return String.fromCodePoint(parseInt(name.slice(2), 16));
      if (name.startsWith('#')) return String.fromCodePoint(parseInt(name.slice(1), 10));
      return ENTITIES[name];
    })
    .trim();
}

function tag(block: string, name: string): string | null {
  const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return match ? decodeXmlText(match[1]) : null;
}

function entries(xml: string, element: 'url' | 'sitemap'): SitemapEntry[] {
  const result: SitemapEntry[] = [];
  const pattern = new RegExp(`<${element}(?:\\s[^>]*)?>([\\s\\S]*?)</${element}>`, 'g');
  for (const match of xml.matchAll(pattern)) {
    const loc = tag(match[1], 'loc');
    if (!loc) continue;
    result.push({ loc, lastmod: tag(match[1], 'lastmod') || null });
  }
  return result;
}

/** Parse sitemap XML. Throws SiteError when the document is neither a urlset nor an index. */
export function parseSitemapXml(xml: string): ParsedSitemap {
  const body = xml.replace(/<!--[\s\S]*?-->/g, '');
  if (/<sitemapindex[\s>]/.test(body)) return { kind: 'index', sitemaps: entries(body, 'sitemap') };
  if (/<urlset[\s>]/.test(body)) return { kind: 'urlset', entries: entries(body, 'url') };
  throw new SiteError('Document is not a sitemap (no <urlset> or <sitemapindex> root)');
}

async function fetchSitemap(rt: Runtime, url: string): Promise<ParsedSitemap> {
  let result;
  try {
    result = await getText(rt, url, { timeoutMs: 60_000, accept: 'application/xml,text/xml' });
  } catch (error) {
    throw new SiteError(
      `Could not fetch ${url}: ${error instanceof Error ? error.message : error}`,
    );
  }
  if (result.status !== 200) throw new SiteError(`${url} returned HTTP ${result.status}`);
  let bytes = result.body;
  // A *.xml.gz file served without Content-Encoding still arrives gzipped.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  try {
    return parseSitemapXml(bytes.toString('utf8'));
  } catch (error) {
    throw new SiteError(`${url}: ${error instanceof Error ? error.message : error}`);
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Read the live sitemap and every child of an index. Any failed child aborts the whole read:
 * a partial sitemap would otherwise look like thousands of removed pages.
 */
export async function readLiveSitemap(
  rt: Runtime,
  sitemapUrl: string,
  options: { childDelayMs?: number } = {},
): Promise<LiveSitemap> {
  const root = await fetchSitemap(rt, sitemapUrl);
  const warnings: string[] = [];
  const urls = new Map<string, string | null>();
  let duplicates = 0;
  let invalid = 0;
  const add = (list: SitemapEntry[]) => {
    for (const { loc, lastmod } of list) {
      if (!isHttpUrl(loc)) {
        invalid++;
        continue;
      }
      if (urls.has(loc)) {
        duplicates++;
        const previous = urls.get(loc) ?? null;
        if (lastmod && (!previous || Date.parse(lastmod) > Date.parse(previous)))
          urls.set(loc, lastmod);
        continue;
      }
      urls.set(loc, lastmod);
    }
  };

  const children: string[] = [];
  if (root.kind === 'urlset') {
    add(root.entries);
  } else {
    for (const [index, child] of root.sitemaps.entries()) {
      if (index > 0 && options.childDelayMs) await rt.sleep(options.childDelayMs);
      children.push(child.loc);
      const parsed = await fetchSitemap(rt, child.loc);
      if (parsed.kind !== 'urlset') {
        throw new SiteError(`${child.loc} is a nested sitemap index; only one level is supported`);
      }
      add(parsed.entries);
    }
    if (!children.length) throw new SiteError(`${sitemapUrl} is a sitemap index with no children`);
  }
  if (duplicates) warnings.push(`${duplicates} duplicate URL(s) across sitemaps were merged`);
  if (invalid)
    warnings.push(`${invalid} sitemap entr(ies) without a valid http(s) <loc> were ignored`);
  if (!urls.size) throw new SiteError(`${sitemapUrl} contains no URLs`);
  return { shape: root.kind, children, urls, warnings };
}

export type PageType = 'job' | 'landing' | 'company' | 'page';

export const PAGE_TYPE_LABELS: Record<PageType, string> = {
  job: 'Job detail pages',
  landing: 'Landing pages',
  company: 'Company pages',
  page: 'Other pages',
};

/** Classify a URL by path so reports and the Google step can treat job pages specially. */
export function pageType(url: string): PageType {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return 'page';
  }
  const segments = path.split('/').filter(Boolean);
  if (segments[0] === 'jobs' && segments.length === 2) return 'job';
  if (segments[0] === 'companies' || segments[0] === 'company') return 'company';
  if (segments[0] === 'q' || /-jobs?$|-remote$/.test(segments[0] ?? '')) return 'landing';
  return 'page';
}
