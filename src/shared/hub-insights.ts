/**
 * Market-wide figures for /insights, /salaries and llms.txt, computed from the same registry as
 * the landing pages (engineering live primaries). Server only.
 */
import type { IndexedJob } from './catalog';
import { hasOutlierAnnualUsd } from './jobs';
import { countryByCode } from './locations';
import { JOB_SOURCES } from './sources';
import { jobStats, salaryStats, type JobStats, type SalaryStats } from './stats';
import { PAY_MIN_SAMPLE, SALARY_PAGE_MIN_SAMPLE } from './hub-config';
import { facetLabel, pageStats } from './hub-copy';
import { hubRegistry, type HubPage } from './hub-registry';

const DAY = 86_400_000;

export interface MarketRow {
  key: string;
  label: string;
  href?: string;
  count: number;
  share: number;
  pay: SalaryStats;
}

let memo: { jobs: IndexedJob[]; stats: JobStats } | undefined;
/** Statistics over every engineering live primary (memoised per registry). */
export function marketStats(): JobStats {
  const { jobs } = hubRegistry();
  if (memo?.jobs !== jobs)
    memo = {
      jobs,
      stats: jobStats(jobs, {
        top: 30,
        minSample: PAY_MIN_SAMPLE,
        now: Date.parse(hubRegistry().snapshotAt),
      }),
    };
  return memo.stats;
}

function rowsFor(kind: 'skill' | 'role', limit: number): MarketRow[] {
  const { landings, jobs } = hubRegistry();
  return landings
    .filter((page) => page.facets[0].kind === kind)
    .slice(0, limit)
    .map((page) => ({
      key: page.facets[0].key,
      label: facetLabel(page.facets[0]),
      href: page.path,
      count: page.count,
      share: page.count / jobs.length,
      pay: pageStats(page).salary,
    }));
}
export const skillRows = (limit = 20) => rowsFor('skill', limit);
export const roleRows = (limit = 40) => rowsFor('role', limit);

export interface CountryRow {
  code: string;
  label: string;
  href?: string;
  listed: number;
  targeted: number;
}
export function countryRows(limit = 15): CountryRow[] {
  const { pages } = hubRegistry();
  const stats = marketStats();
  const targeted = new Map(stats.countriesTargeted.map((item) => [item.key, item.count]));
  return stats.countries.slice(0, limit).map((item) => {
    const country = countryByCode(item.key);
    const path = country ? `/remote-jobs/in/${country.slug}` : undefined;
    return {
      code: item.key,
      label: country?.name ?? item.key,
      href: path && pages.has(path) ? path : undefined,
      listed: item.count,
      targeted: targeted.get(item.key) ?? 0,
    };
  });
}

export interface Band {
  label: string;
  count: number;
  share: number;
}
const BANDS: [number, number, string][] = [
  [0, 100_000, 'Under $100k'],
  [100_000, 150_000, '$100k–$150k'],
  [150_000, 200_000, '$150k–$200k'],
  [200_000, 250_000, '$200k–$250k'],
  [250_000, Infinity, '$250k and above'],
];
/** Annual USD range midpoints in bands (same inclusion rules as salaryStats). */
export function payBands(jobs: IndexedJob[]): { bands: Band[]; n: number } {
  const midpoints: number[] = [];
  for (const job of jobs) {
    const pay = job.salaryDetails;
    if (!pay || pay.currency !== 'USD' || pay.period !== 'YEAR') continue;
    if (pay.min === undefined || pay.max === undefined) continue;
    if (hasOutlierAnnualUsd(pay)) continue;
    midpoints.push((pay.min + pay.max) / 2);
  }
  const n = midpoints.length;
  return {
    n,
    bands: BANDS.map(([low, high, label]) => {
      const count = midpoints.filter((v) => v >= low && v < high).length;
      return { label, count, share: n ? count / n : 0 };
    }),
  };
}

export interface SourceRow {
  name: string;
  label: string;
  count: number;
  share: number;
  payShare: number;
}
export function sourceRows(): SourceRow[] {
  const { jobs } = hubRegistry();
  return JOB_SOURCES.map((source) => {
    const list = jobs.filter((job) => job.source === source.name);
    return {
      name: source.name,
      label: source.label,
      count: list.length,
      share: jobs.length ? list.length / jobs.length : 0,
      payShare: salaryStats(list, Infinity).disclosed.share,
    };
  })
    .filter((row) => row.count)
    .sort((a, b) => b.count - a.count);
}

export interface FreshnessRow {
  label: string;
  count: number;
  share: number;
}
/** Listing age at the snapshot time (so the table matches the dated headline). */
export function freshnessRows(now = Date.parse(hubRegistry().snapshotAt)): FreshnessRow[] {
  const { jobs } = hubRegistry();
  const buckets: [number, number, string][] = [
    // Ages are [low, high) in days: a listing 7.5 days old is "1 to 2 weeks", not "8 to 14 days".
    [0, 1, 'Within 24 hours'],
    [1, 7, '1 day to 1 week'],
    [7, 14, '1 to 2 weeks'],
    [14, 31, '2 weeks to 30 days'],
  ];
  return buckets.map(([low, high, label]) => {
    const count = jobs.filter((job) => {
      const age = (now - Date.parse(job.posted_at)) / DAY;
      return age >= low && age < high;
    }).length;
    return { label, count, share: jobs.length ? count / jobs.length : 0 };
  });
}

export interface LevelPayRow {
  key: string;
  label: string;
  count: number;
  payShare: number;
  pay: SalaryStats;
  /** Postings with an annual USD range (any sample size). */
  annualN: number;
}
const LEVEL_ORDER: [string, string][] = [
  ['intern', 'Intern'],
  ['junior', 'Junior'],
  ['mid', 'Mid level'],
  ['senior', 'Senior'],
  ['lead', 'Lead, staff and manager'],
  ['', 'Not stated'],
];
export function levelPayRows(jobs: IndexedJob[] = hubRegistry().jobs): LevelPayRow[] {
  return LEVEL_ORDER.map(([key, label]) => {
    const list = jobs.filter((job) => (job.experience || '') === key);
    const pay = salaryStats(list, PAY_MIN_SAMPLE);
    const annualN = salaryStats(list, 0).annualUsd?.n ?? 0;
    return { key, label, count: list.length, payShare: pay.disclosed.share, pay, annualN };
  }).filter((row) => row.count);
}

/** Salary pages, largest sample first, with their figures. */
export function salaryRows(
  kind?: 'skill' | 'role',
): { page: HubPage; label: string; pay: SalaryStats }[] {
  return hubRegistry()
    .salaries.filter((page) => !kind || page.facets[0].kind === kind)
    .map((page) => ({
      page,
      label: facetLabel(page.facets[0]),
      pay: salaryStats(page.jobs, SALARY_PAGE_MIN_SAMPLE),
    }));
}
