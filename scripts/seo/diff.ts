/**
 * Compare the live sitemap with the snapshot saved by the previous successful run.
 */
import { pageType, type PageType } from './sitemap';

export type Snapshot = Record<string, string | null>;

export interface Change {
  url: string;
  type: PageType;
  lastmod: string | null;
  previousLastmod?: string | null;
}

export interface SitemapDiff {
  baseline: 'previous-run' | 'first-run';
  added: Change[];
  updated: Change[];
  removed: Change[];
  /** First run only: URLs recorded as the baseline without being submitted. */
  baselinedWithoutSubmitting: number;
  firstRunWindowHours?: number;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Whether two lastmod values describe the same modification. A value appearing or disappearing is
 * not a change (the sitemap gained or lost metadata, not the page), and when either side is
 * date-only we compare calendar dates so a format change does not mark every URL as updated.
 */
export function sameLastmod(a: string | null, b: string | null): boolean {
  if (!a || !b) return true;
  if (a === b) return true;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return a.trim() === b.trim();
  if (DATE_ONLY.test(a.trim()) || DATE_ONLY.test(b.trim())) {
    return new Date(ta).toISOString().slice(0, 10) === new Date(tb).toISOString().slice(0, 10);
  }
  return ta === tb;
}

const time = (value: string | null) => (value ? Date.parse(value) || 0 : 0);
const newestFirst = (a: Change, b: Change) =>
  time(b.lastmod) - time(a.lastmod) || a.url.localeCompare(b.url);

export function diffSnapshots(
  previous: Snapshot | null,
  current: Map<string, string | null>,
  options: { now: number; firstRunWindowHours: number },
): SitemapDiff {
  if (!previous) {
    // No trustworthy baseline: never mass-submit. Only URLs whose lastmod falls inside the recent
    // window count as new; nothing counts as changed or removed.
    const since = options.now - options.firstRunWindowHours * 3_600_000;
    const until = options.now + 86_400_000; // tolerate clock skew / timezone-less dates
    const added: Change[] = [];
    for (const [url, lastmod] of current) {
      const at = lastmod ? Date.parse(lastmod) : NaN;
      if (!Number.isNaN(at) && at >= since && at <= until) {
        added.push({ url, type: pageType(url), lastmod });
      }
    }
    return {
      baseline: 'first-run',
      added: added.sort(newestFirst),
      updated: [],
      removed: [],
      baselinedWithoutSubmitting: current.size - added.length,
      firstRunWindowHours: options.firstRunWindowHours,
    };
  }

  const added: Change[] = [];
  const updated: Change[] = [];
  const removed: Change[] = [];
  for (const [url, lastmod] of current) {
    if (!Object.hasOwn(previous, url)) {
      added.push({ url, type: pageType(url), lastmod });
    } else if (!sameLastmod(previous[url], lastmod)) {
      updated.push({ url, type: pageType(url), lastmod, previousLastmod: previous[url] });
    }
  }
  for (const url of Object.keys(previous)) {
    if (!current.has(url)) removed.push({ url, type: pageType(url), lastmod: previous[url] });
  }
  return {
    baseline: 'previous-run',
    added: added.sort(newestFirst),
    updated: updated.sort(newestFirst),
    removed: removed.sort((a, b) => a.url.localeCompare(b.url)),
    baselinedWithoutSubmitting: 0,
  };
}

/** A sitemap that lost most of its URLs is far more likely broken than intentionally emptied. */
export function isSuspiciousShrink(previousCount: number, removedCount: number): boolean {
  return previousCount >= 100 && removedCount > previousCount * 0.5;
}

export function countByType(changes: Change[]): Record<PageType, number> {
  const counts: Record<PageType, number> = { job: 0, landing: 0, company: 0, page: 0 };
  for (const change of changes) counts[change.type]++;
  return counts;
}
