/**
 * Pure checkers of the SEO audit (scripts/seo/audit.ts). Each takes fetched text or parsed facts
 * and returns findings; none of them performs I/O, so every one is unit-tested against small
 * fixtures (tests/seo-audit.test.ts).
 */
import { AI_AGENTS, SITE_URL } from '../../src/shared/seo';
import { hasType, isNoindex, jsonLdNodes, type PageFacts } from './audit-html';
import { isAllowed, parseRobots } from './audit-robots';
import { decodeXmlText, parseSitemapXml, type SitemapEntry } from './sitemap';

export type Level = 'error' | 'warning' | 'info';
export interface Finding {
  level: Level;
  /** Stable check id, e.g. "page.canonical". */
  check: string;
  message: string;
  url?: string;
}

export const CANONICAL_ORIGIN = new URL(SITE_URL).origin;
export const TITLE_RANGE = [15, 70] as const;
export const DESCRIPTION_RANGE = [50, 170] as const;
/** Sitemap protocol limits per file. */
export const SITEMAP_MAX_URLS = 50_000;
export const SITEMAP_MAX_BYTES = 50 * 1024 * 1024;
/** Clock skew tolerated before a date counts as "in the future". */
const SKEW_MS = 10 * 60_000;

const finding = (level: Level, check: string, message: string, url?: string): Finding => ({
  level,
  check,
  message,
  ...(url ? { url } : {}),
});

export function isCanonicalHost(url: string, origin = CANONICAL_ORIGIN): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

/** Canonical URL comparison: identical, ignoring a trailing slash on non-root paths. */
export function sameUrl(a: string, b: string): boolean {
  const norm = (value: string) => {
    try {
      const url = new URL(value);
      url.hash = '';
      if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
      return url.href;
    } catch {
      return value;
    }
  };
  return norm(a) === norm(b);
}

export interface PageResponse {
  status: number;
  xRobotsTag: string | null;
  contentType: string | null;
}

/**
 * Checks for a page listed in the sitemap: it must be a 200, self-canonical on the canonical host,
 * indexable, titled, described, with one h1, a language, Open Graph basics and valid JSON-LD.
 */
export function checkSitemapPage(
  url: string,
  facts: PageFacts | null,
  response: PageResponse,
): Finding[] {
  const out: Finding[] = [];
  if (response.status !== 200) {
    const what =
      response.status >= 300 && response.status < 400 ? 'redirects' : `returns ${response.status}`;
    return [finding('error', 'page.status', `Sitemap URL ${what}`, url)];
  }
  if (!facts) return [finding('error', 'page.html', 'Sitemap URL is not an HTML page', url)];
  if (isNoindex(facts, response.xRobotsTag))
    out.push(finding('error', 'page.noindex', 'Sitemap URL is marked noindex', url));
  if (facts.canonical.length !== 1)
    out.push(
      finding(
        'error',
        'page.canonical',
        `Expected one canonical link, found ${facts.canonical.length}`,
        url,
      ),
    );
  else if (!sameUrl(facts.canonical[0], url))
    out.push(
      finding(
        'error',
        'page.canonical',
        `Canonical points elsewhere (${facts.canonical[0]}); sitemaps must list canonical URLs`,
        url,
      ),
    );
  else if (!isCanonicalHost(facts.canonical[0]))
    out.push(finding('error', 'page.canonical', `Canonical is not on ${CANONICAL_ORIGIN}`, url));
  out.push(...checkPageBasics(url, facts));
  return out;
}

/** Title, description, headings, language, Open Graph, JSON-LD and markup hygiene. */
export function checkPageBasics(url: string, facts: PageFacts): Finding[] {
  const out: Finding[] = [];
  if (!facts.title) out.push(finding('error', 'page.title', 'Missing or empty <title>', url));
  else if (facts.title.length < TITLE_RANGE[0] || facts.title.length > TITLE_RANGE[1])
    out.push(
      finding(
        'warning',
        'page.title-length',
        `Title is ${facts.title.length} characters (aim for ${TITLE_RANGE[0]}–${TITLE_RANGE[1]}): "${facts.title}"`,
        url,
      ),
    );
  if (facts.titleCount > 1)
    out.push(finding('error', 'page.title', `${facts.titleCount} <title> elements`, url));
  if (!facts.description?.trim())
    out.push(finding('error', 'page.description', 'Missing or empty meta description', url));
  else if (
    facts.description.length < DESCRIPTION_RANGE[0] ||
    facts.description.length > DESCRIPTION_RANGE[1]
  )
    out.push(
      finding(
        'warning',
        'page.description-length',
        `Meta description is ${facts.description.length} characters (aim for ${DESCRIPTION_RANGE[0]}–${DESCRIPTION_RANGE[1]})`,
        url,
      ),
    );
  if (facts.h1Count !== 1)
    out.push(finding('error', 'page.h1', `Expected exactly one <h1>, found ${facts.h1Count}`, url));
  if (facts.mainCount !== 1)
    out.push(
      finding('error', 'page.main', `Expected one <main> landmark, found ${facts.mainCount}`, url),
    );
  if (!facts.lang) out.push(finding('error', 'page.lang', '<html> has no lang attribute', url));
  const missingOg = ['og:title', 'og:description', 'og:url', 'og:image', 'og:type'].filter(
    (property) => !facts.og[property],
  );
  if (missingOg.length)
    out.push(finding('error', 'page.og', `Missing Open Graph: ${missingOg.join(', ')}`, url));
  else if (facts.canonical[0] && !sameUrl(facts.og['og:url'], facts.canonical[0]))
    out.push(finding('warning', 'page.og', 'og:url differs from the canonical URL', url));
  facts.jsonLd.forEach((block, index) => {
    if (!block.ok)
      out.push(
        finding(
          'error',
          'page.jsonld',
          `JSON-LD block ${index + 1} does not parse: ${block.error}`,
          url,
        ),
      );
  });
  if (facts.duplicateIds.length)
    out.push(
      finding(
        'error',
        'page.ids',
        `Duplicate element ids: ${facts.duplicateIds.slice(0, 5).join(', ')}`,
        url,
      ),
    );
  if (facts.unsafeBlankLinks)
    out.push(
      finding(
        'error',
        'page.noopener',
        `${facts.unsafeBlankLinks} target="_blank" link(s) without rel="noopener"`,
        url,
      ),
    );
  if (facts.title && !facts.metadataInHead)
    out.push(
      finding(
        'warning',
        'page.head',
        'Title, description or canonical is outside <head> (streamed metadata); crawlers that do not run JavaScript may miss it',
        url,
      ),
    );
  return out;
}

/** Titles and descriptions must be unique. Repeats among job pages are warnings (source data). */
export function checkUniqueness(
  pages: { url: string; title: string | null; description: string | null; job: boolean }[],
): Finding[] {
  const out: Finding[] = [];
  for (const field of ['title', 'description'] as const) {
    const groups = new Map<string, typeof pages>();
    for (const page of pages) {
      const value = page[field]?.trim();
      if (!value) continue;
      groups.set(value, [...(groups.get(value) ?? []), page]);
    }
    for (const [value, group] of groups) {
      if (group.length < 2) continue;
      const level: Level = group.every((page) => page.job) ? 'warning' : 'error';
      out.push(
        finding(
          level,
          `page.duplicate-${field}`,
          `${group.length} pages share the ${field} "${value.slice(0, 90)}": ${group
            .slice(0, 4)
            .map((page) => page.url)
            .join(', ')}`,
          group[0].url,
        ),
      );
    }
  }
  return out;
}

const GOOGLE_SALARY_UNITS = new Set(['HOUR', 'DAY', 'WEEK', 'MONTH', 'YEAR']);
const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value));

export interface JobPostingContext {
  url: string;
  now: number;
  /** The page is noindex (JobPosting on such a page is wasted or contradictory). */
  noindex: boolean;
  /** Source board of the listing, when known; non-syndicatable sources must carry no markup. */
  source?: string;
  canSyndicate?: (source: string) => boolean;
}

/** Google's documented requirements for JobPosting, plus our honesty rules. */
export function checkJobPostings(facts: PageFacts, ctx: JobPostingContext): Finding[] {
  const out: Finding[] = [];
  const postings = facts.jsonLd
    .flatMap((block) => (block.ok ? jsonLdNodes(block.value) : []))
    .filter((node) => hasType(node, 'JobPosting'));
  if (!postings.length) return out;
  const { url } = ctx;
  if (ctx.noindex)
    out.push(finding('error', 'jobposting.noindex', 'JobPosting markup on a noindex page', url));
  const sources = [
    ctx.source,
    ...postings.map((p) => (p.identifier as { name?: unknown } | undefined)?.name),
  ].filter((value): value is string => typeof value === 'string' && !!value);
  if (ctx.canSyndicate && sources.some((source) => !ctx.canSyndicate!(source)))
    out.push(
      finding(
        'error',
        'jobposting.syndication',
        `JobPosting on a listing from a source that forbids redistribution (${sources.join(', ')})`,
        url,
      ),
    );
  if (postings.length > 1)
    out.push(finding('error', 'jobposting.count', `${postings.length} JobPosting nodes`, url));
  for (const posting of postings) {
    const missing = ['title', 'description', 'datePosted', 'hiringOrganization'].filter(
      (key) => posting[key] === undefined || posting[key] === '' || posting[key] === null,
    );
    const org = posting.hiringOrganization as { name?: unknown } | undefined;
    if (posting.hiringOrganization && (typeof org?.name !== 'string' || !org.name.trim()))
      missing.push('hiringOrganization.name');
    const remote = posting.jobLocationType === 'TELECOMMUTE';
    if (!remote && !posting.jobLocation) missing.push('jobLocation (or jobLocationType)');
    if (missing.length)
      out.push(
        finding('error', 'jobposting.required', `Missing required: ${missing.join(', ')}`, url),
      );
    if (remote) {
      const requirements = posting.applicantLocationRequirements;
      const list = Array.isArray(requirements) ? requirements : requirements ? [requirements] : [];
      if (
        !list.length ||
        list.some((item) => {
          const node = item as { '@type'?: unknown; name?: unknown };
          return typeof node?.name !== 'string' || !node.name.trim() || !node['@type'];
        })
      )
        out.push(
          finding(
            'error',
            'jobposting.location',
            'Remote JobPosting without named applicantLocationRequirements',
            url,
          ),
        );
    }
    if ('directApply' in posting && typeof posting.directApply !== 'boolean')
      out.push(finding('error', 'jobposting.directApply', 'directApply must be a boolean', url));
    else if (!('directApply' in posting))
      out.push(finding('warning', 'jobposting.directApply', 'directApply is not stated', url));
    if (posting.datePosted !== undefined) {
      if (!isDate(posting.datePosted))
        out.push(
          finding(
            'error',
            'jobposting.datePosted',
            `Invalid datePosted "${posting.datePosted}"`,
            url,
          ),
        );
      else if (Date.parse(posting.datePosted) > ctx.now + SKEW_MS)
        out.push(
          finding(
            'error',
            'jobposting.datePosted',
            `datePosted is in the future (${posting.datePosted})`,
            url,
          ),
        );
    }
    if (posting.validThrough !== undefined) {
      if (!isDate(posting.validThrough))
        out.push(
          finding(
            'error',
            'jobposting.validThrough',
            `Invalid validThrough "${posting.validThrough}"`,
            url,
          ),
        );
      else if (Date.parse(posting.validThrough) < ctx.now)
        out.push(
          finding(
            'error',
            'jobposting.validThrough',
            `validThrough is in the past (${posting.validThrough}): an expired listing still carries markup`,
            url,
          ),
        );
    }
    if (posting.baseSalary !== undefined) {
      const salary = posting.baseSalary as {
        currency?: unknown;
        value?: { unitText?: unknown; value?: unknown; minValue?: unknown; maxValue?: unknown };
      };
      const value = salary.value;
      const amount = [value?.value, value?.minValue, value?.maxValue].some(
        (n) => typeof n === 'number' && n > 0,
      );
      if (
        typeof salary.currency !== 'string' ||
        !/^[A-Z]{3}$/.test(salary.currency) ||
        !GOOGLE_SALARY_UNITS.has(String(value?.unitText)) ||
        !amount
      )
        out.push(
          finding(
            'error',
            'jobposting.baseSalary',
            'baseSalary needs an ISO currency, a unitText of HOUR/DAY/WEEK/MONTH/YEAR and an amount',
            url,
          ),
        );
    }
    if (
      typeof posting.url === 'string' &&
      facts.canonical[0] &&
      !sameUrl(posting.url, facts.canonical[0])
    )
      out.push(
        finding('warning', 'jobposting.url', 'JobPosting url differs from the canonical URL', url),
      );
  }
  return out;
}

export interface SitemapFileResult {
  findings: Finding[];
  kind: 'urlset' | 'index' | null;
  entries: SitemapEntry[];
}

const W3C_DATE = /^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?)?)?$/;

/** One sitemap file: parses, within protocol limits, canonical host only, sane lastmod. */
export function checkSitemapFile(
  url: string,
  body: string,
  options: { now: number; child?: boolean; origin?: string },
): SitemapFileResult {
  const out: Finding[] = [];
  const origin = options.origin ?? CANONICAL_ORIGIN;
  let parsed;
  try {
    parsed = parseSitemapXml(body);
  } catch (error) {
    return {
      findings: [
        finding(
          'error',
          'sitemap.parse',
          String(error instanceof Error ? error.message : error),
          url,
        ),
      ],
      kind: null,
      entries: [],
    };
  }
  const wellFormed = xmlWellFormedError(body);
  if (wellFormed)
    out.push(finding('error', 'sitemap.xml', `Not well-formed XML: ${wellFormed}`, url));
  const bytes = Buffer.byteLength(body);
  if (bytes > SITEMAP_MAX_BYTES)
    out.push(
      finding('error', 'sitemap.size', `${(bytes / 1048576).toFixed(1)} MB exceeds 50 MB`, url),
    );
  const entries = parsed.kind === 'urlset' ? parsed.entries : parsed.sitemaps;
  if (entries.length > SITEMAP_MAX_URLS)
    out.push(finding('error', 'sitemap.size', `${entries.length} entries exceed 50,000`, url));
  if (parsed.kind === 'index' && options.child)
    out.push(
      finding(
        'error',
        'sitemap.nesting',
        'A sitemap index lists another sitemap index (only one level is allowed)',
        url,
      ),
    );
  if (!entries.length) out.push(finding('error', 'sitemap.empty', 'Sitemap has no entries', url));
  let offHost = 0;
  let badDates = 0;
  let futureDates = 0;
  for (const entry of entries) {
    if (!isCanonicalHost(entry.loc, origin)) {
      if (offHost++ < 3)
        out.push(finding('error', 'sitemap.host', `Entry not on ${origin}: ${entry.loc}`, url));
    }
    if (entry.lastmod) {
      if (!W3C_DATE.test(entry.lastmod) || Number.isNaN(Date.parse(entry.lastmod))) {
        if (badDates++ < 3)
          out.push(
            finding(
              'error',
              'sitemap.lastmod',
              `Invalid lastmod "${entry.lastmod}" for ${entry.loc}`,
              url,
            ),
          );
      } else if (Date.parse(entry.lastmod) > options.now + SKEW_MS) {
        if (futureDates++ < 3)
          out.push(
            finding(
              'error',
              'sitemap.lastmod',
              `lastmod in the future (${entry.lastmod}) for ${entry.loc}`,
              url,
            ),
          );
      }
    }
  }
  for (const [count, label] of [
    [offHost, 'off-host entries'],
    [badDates, 'invalid lastmod values'],
    [futureDates, 'future lastmod values'],
  ] as const)
    if (count > 3) out.push(finding('error', 'sitemap.summary', `${count} ${label} in total`, url));
  return { findings: out, kind: parsed.kind, entries };
}

/** Duplicate URLs across every sitemap file. */
export function checkSitemapDuplicates(
  files: { url: string; entries: SitemapEntry[] }[],
): Finding[] {
  const seen = new Map<string, string>();
  const duplicates: string[] = [];
  for (const file of files)
    for (const entry of file.entries) {
      if (seen.has(entry.loc)) duplicates.push(entry.loc);
      else seen.set(entry.loc, file.url);
    }
  if (!duplicates.length) return [];
  return [
    finding(
      'error',
      'sitemap.duplicates',
      `${duplicates.length} duplicate URL(s), e.g. ${duplicates.slice(0, 3).join(', ')}`,
    ),
  ];
}

/** robots.txt parses, names the canonical sitemap and does not block any sitemap URL. */
export function checkRobotsTxt(
  text: string,
  options: { sitemapUrl: string; sitemapUrls: string[]; agents?: string[] },
): Finding[] {
  const out: Finding[] = [];
  const robots = parseRobots(text);
  const url = new URL('/robots.txt', options.sitemapUrl).href;
  for (const line of robots.invalidLines.slice(0, 5))
    out.push(
      finding(
        'error',
        'robots.syntax',
        `Line ${line.line} is not "field: value": ${line.text}`,
        url,
      ),
    );
  if (robots.orphanRules)
    out.push(
      finding(
        'error',
        'robots.syntax',
        `${robots.orphanRules} rule(s) before any User-agent line`,
        url,
      ),
    );
  if (!robots.groups.some((group) => group.agents.includes('*')))
    out.push(finding('error', 'robots.groups', 'No "User-agent: *" group', url));
  if (!robots.sitemaps.includes(options.sitemapUrl))
    out.push(finding('error', 'robots.sitemap', `Does not name ${options.sitemapUrl}`, url));
  // Named agent groups replace the wildcard group. A permissive wildcard alone proves little.
  const agents = options.agents ?? [
    'Googlebot',
    'Bingbot',
    '*',
    ...AI_AGENTS.filter(({ ua }) => ua).map(({ token }) => token),
  ];
  for (const agent of agents) {
    const inaccessible = [
      new URL(options.sitemapUrl).pathname,
      '/llms.txt',
      '/insights.md',
      '/api/openapi.json',
    ].filter((path) => !isAllowed(robots, agent, path));
    if (inaccessible.length)
      out.push(
        finding(
          'error',
          'robots.blocks-discovery',
          `${agent} may not fetch ${inaccessible.join(', ')}`,
          url,
        ),
      );
    const blocked = options.sitemapUrls.filter((loc) => {
      const parsed = new URL(loc);
      return !isAllowed(robots, agent, `${parsed.pathname}${parsed.search}`);
    });
    if (blocked.length)
      out.push(
        finding(
          'error',
          'robots.blocks-sitemap',
          `${agent} may not crawl ${blocked.length} sitemap URL(s), e.g. ${blocked.slice(0, 3).join(', ')}`,
          url,
        ),
      );
  }
  return out;
}

/**
 * XML well-formedness (no DTD support needed): one root, balanced tags, quoted attributes, valid
 * entity references, no stray "<" or "&". Returns the first problem or null.
 */
export function xmlWellFormedError(xml: string): string | null {
  const text = xml.replace(/^﻿/, '');
  const token =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/?([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g;
  const stack: string[] = [];
  let roots = 0;
  let last = 0;
  for (const match of text.matchAll(token)) {
    const between = text.slice(last, match.index);
    if (!stack.length && between.trim() && roots) return 'text after the root element';
    if (!stack.length && between.trim()) return 'text before the root element';
    last = match.index + match[0].length;
    const raw = match[0];
    if (raw === '<') return `stray "<" at offset ${match.index}`;
    if (raw.startsWith('&')) return `unescaped "&" at offset ${match.index}`;
    if (!match[1]) {
      if (raw.startsWith('<![CDATA[') && !stack.length) return 'CDATA outside the root element';
      continue;
    }
    const name = match[1];
    if (raw.startsWith('</')) {
      if (match[2]?.trim() || match[3]) return `malformed closing tag </${name}>`;
      const open = stack.pop();
      if (open !== name) return `</${name}> closes <${open ?? 'nothing'}>`;
      continue;
    }
    if (!stack.length) {
      roots++;
      if (roots > 1) return 'more than one root element';
    }
    const attributes = [...(match[2] ?? '').matchAll(/([A-Za-z_][\w.:-]*)\s*=/g)].map((m) => m[1]);
    if (new Set(attributes).size !== attributes.length) return `duplicate attribute on <${name}>`;
    if (!match[3]) stack.push(name);
  }
  if (text.slice(last).trim()) return 'text after the root element';
  if (stack.length) return `<${stack.at(-1)}> is never closed`;
  if (!roots) return 'no root element';
  return null;
}

export interface FeedItem {
  title: string;
  link: string;
}

/** RSS 2.0 / Atom: well-formed, has items, every item links to a page on the canonical host. */
export function checkFeed(
  url: string,
  xml: string,
  options: {
    /** Source board for a job page URL, when known. */
    sourceOf?: (link: string) => string | undefined;
    canSyndicate?: (source: string) => boolean;
    maxItems?: number;
  } = {},
): { findings: Finding[]; items: FeedItem[] } {
  const out: Finding[] = [];
  const error = xmlWellFormedError(xml);
  if (error)
    return {
      findings: [finding('error', 'feed.xml', `Not well-formed XML: ${error}`, url)],
      items: [],
    };
  const isAtom = /<feed[\s>]/.test(xml) && !/<rss[\s>]/.test(xml);
  const items: FeedItem[] = [];
  const itemPattern = isAtom ? /<entry\b[\s\S]*?<\/entry>/g : /<item\b[\s\S]*?<\/item>/g;
  for (const [block] of xml.matchAll(itemPattern)) {
    const title = decodeXmlText(block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? '');
    const link = isAtom
      ? decodeXmlText(block.match(/<link\b[^>]*href="([^"]*)"/)?.[1] ?? '')
      : decodeXmlText(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? '');
    items.push({ title, link });
  }
  if (!isAtom && !/<rss[\s>]/.test(xml))
    out.push(
      finding('error', 'feed.format', 'Neither an RSS <rss> nor an Atom <feed> document', url),
    );
  if (!items.length) out.push(finding('error', 'feed.items', 'Feed has no items', url));
  if (options.maxItems && items.length > options.maxItems)
    out.push(
      finding(
        'warning',
        'feed.items',
        `${items.length} items (expected at most ${options.maxItems})`,
        url,
      ),
    );
  const offHost = items.filter((item) => !isCanonicalHost(item.link));
  if (offHost.length)
    out.push(
      finding(
        'error',
        'feed.links',
        `${offHost.length} item link(s) not on ${CANONICAL_ORIGIN}, e.g. ${offHost[0].link}`,
        url,
      ),
    );
  if (/Invalid Date/.test(xml))
    out.push(finding('error', 'feed.dates', 'Feed contains "Invalid Date"', url));
  if (options.sourceOf && options.canSyndicate) {
    const restricted = items.filter((item) => {
      const source = options.sourceOf!(item.link);
      return source !== undefined && !options.canSyndicate!(source);
    });
    if (restricted.length)
      out.push(
        finding(
          'error',
          'feed.syndication',
          `${restricted.length} item(s) from sources that forbid redistribution, e.g. ${restricted[0].link}`,
          url,
        ),
      );
  }
  return { findings: out, items };
}

/** /api/openapi.json parses and describes /api/jobs as OpenAPI 3.1. */
export function checkOpenApi(url: string, body: string): Finding[] {
  let doc: { openapi?: unknown; paths?: Record<string, unknown>; info?: unknown };
  try {
    doc = JSON.parse(body);
  } catch (error) {
    return [
      finding(
        'error',
        'openapi.parse',
        `Does not parse: ${error instanceof Error ? error.message : error}`,
        url,
      ),
    ];
  }
  const out: Finding[] = [];
  if (typeof doc.openapi !== 'string' || !doc.openapi.startsWith('3.1'))
    out.push(
      finding(
        'error',
        'openapi.version',
        `openapi is "${String(doc.openapi)}", expected 3.1.x`,
        url,
      ),
    );
  if (!doc.info) out.push(finding('error', 'openapi.info', 'Missing info', url));
  if (!doc.paths || !doc.paths['/api/jobs'])
    out.push(finding('error', 'openapi.paths', 'Does not describe /api/jobs', url));
  return out;
}

/** Links in an llms.txt file (Markdown links and bare URLs), resolved against the site. */
export function llmsTxtLinks(text: string, base: string): string[] {
  const links = new Set<string>();
  for (const match of text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g))
    links.add(match[1]);
  for (const match of text.matchAll(/(?<![("<\w])(https?:\/\/[^\s)<>"']+)/g))
    links.add(match[1].replace(/[.,;:]+$/, ''));
  return [...links].flatMap((link) => {
    try {
      return [new URL(link, base).href];
    } catch {
      return [];
    }
  });
}

export interface TaxonomyJob {
  role?: string;
  skills?: string[];
  tags: string[];
}

/** Informational: share of live jobs without a detected role or skill, and the commonest unmapped tags. */
export function taxonomyCoverage(
  jobs: TaxonomyJob[],
  options: { skillLabels: Set<string>; isMapped: (tag: string) => boolean; top?: number },
): { total: number; noRole: number; noSkill: number; unmapped: { tag: string; jobs: number }[] } {
  const counts = new Map<string, { tag: string; jobs: number }>();
  for (const job of jobs) {
    for (const tag of new Set(job.tags)) {
      const key = tag.trim().toLowerCase();
      if (!key || options.skillLabels.has(key) || options.isMapped(tag)) continue;
      const entry = counts.get(key) ?? { tag, jobs: 0 };
      entry.jobs++;
      counts.set(key, entry);
    }
  }
  return {
    total: jobs.length,
    noRole: jobs.filter((job) => !job.role).length,
    noSkill: jobs.filter((job) => !job.skills?.length).length,
    unmapped: [...counts.values()].sort((a, b) => b.jobs - a.jobs).slice(0, options.top ?? 15),
  };
}

/** Deterministic job sample: the newest `newest` by lastmod plus `hashed` chosen by URL hash. */
export function sampleJobUrls(
  entries: SitemapEntry[],
  options: { newest: number; hashed: number; full?: boolean },
  hash: (value: string) => string,
): string[] {
  if (options.full) return entries.map((entry) => entry.loc);
  const byDate = [...entries].sort(
    (a, b) =>
      (Date.parse(b.lastmod ?? '') || 0) - (Date.parse(a.lastmod ?? '') || 0) ||
      a.loc.localeCompare(b.loc),
  );
  const chosen = new Set(byDate.slice(0, options.newest).map((entry) => entry.loc));
  const rest = entries
    .filter((entry) => !chosen.has(entry.loc))
    .map((entry) => ({ loc: entry.loc, key: hash(entry.loc) }))
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(0, options.hashed);
  for (const entry of rest) chosen.add(entry.loc);
  return [...chosen];
}
