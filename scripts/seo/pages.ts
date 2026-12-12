/**
 * Read-only inspection of a live page: HTTP status, robots directives and JobPosting markup.
 * Used to decide eligibility for the Google Indexing API, which only accepts JobPosting pages.
 */
import { getText, type Runtime } from './runtime';

export interface PageInspection {
  url: string;
  status: number | null;
  noindex: boolean;
  jobPosting: boolean;
  error?: string;
}

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null;
}

const blocksIndexing = (directives: string) => /(^|[\s,])(noindex|none)([\s,]|$)/i.test(directives);

/** True when a robots/googlebot meta tag or an X-Robots-Tag header says noindex. */
export function hasNoindex(html: string, xRobotsTag: string | null): boolean {
  // Header values may be scoped ("googlebot: noindex"); drop the scope and look for the directive.
  if (xRobotsTag && blocksIndexing(xRobotsTag.replace(/[a-z_-]+\s*:/gi, ' '))) return true;
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const name = attribute(tag, 'name')?.toLowerCase();
    if (name !== 'robots' && name !== 'googlebot') continue;
    if (blocksIndexing(attribute(tag, 'content') ?? '')) return true;
  }
  return false;
}

function containsJobPosting(node: unknown, depth = 0): boolean {
  if (depth > 20 || node === null || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some((item) => containsJobPosting(item, depth + 1));
  const record = node as Record<string, unknown>;
  const type = record['@type'];
  if (type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'))) return true;
  return Object.values(record).some((value) => containsJobPosting(value, depth + 1));
}

/** True when any parseable application/ld+json block declares a JobPosting. */
export function hasJobPosting(html: string): boolean {
  const pattern =
    /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const [, json] of html.matchAll(pattern)) {
    try {
      if (containsJobPosting(JSON.parse(json))) return true;
    } catch {
      // Malformed block: Google would ignore it too.
    }
  }
  return false;
}

export async function inspectPage(rt: Runtime, url: string): Promise<PageInspection> {
  try {
    // Redirects are not followed: a redirected URL is neither a live JobPosting nor a 404/410.
    const { status, headers, body } = await getText(rt, url, {
      redirect: 'manual',
      accept: 'text/html',
    });
    const html = status === 200 ? body.toString('utf8') : '';
    return {
      url,
      status,
      noindex: hasNoindex(html, headers.get('x-robots-tag')),
      jobPosting: status === 200 && hasJobPosting(html),
    };
  } catch (error) {
    return {
      url,
      status: null,
      noindex: false,
      jobPosting: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
