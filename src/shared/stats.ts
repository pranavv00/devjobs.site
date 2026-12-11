/**
 * Market statistics for any job set (landing pages, company pages, the homepage).
 *
 * Pay provenance: salary figures use only structured pay the source provided (`salaryDetails`),
 * restricted to annual USD amounts. Nothing is converted between currencies, annualised from
 * hourly/monthly rates or estimated. Every figure carries its sample size `n`, and figures are
 * null below `minSample`.
 *
 * Countries are strict (jobs that list the country); worldwide jobs are reported separately.
 */
import type { CatalogJob } from './jobs';
import { REGIONS, regionsOfCountry, relatedRegions } from './regions';

const DAY = 86_400_000;

export interface Counted<K extends string = string> {
  key: K;
  count: number;
}
export interface PayFigure {
  /** Number of postings the figure is computed from. */
  n: number;
  value: number;
}
export interface SalaryStats {
  /** Postings with any salary text or structured pay. */
  disclosed: { n: number; share: number };
  /** Postings with structured pay from the source (any currency/period). */
  structured: { n: number; share: number };
  /**
   * Annual USD pay. Midpoints use postings with both min and max; typical min/max use every
   * posting that states that bound. Null when fewer than `minSample` postings qualify.
   */
  annualUsd: {
    n: number;
    /** p25 of range midpoints. */
    p25: number;
    median: number;
    /** p75 of range midpoints. p25–p75 is the "middle half". */
    p75: number;
    typicalMin: PayFigure | null;
    typicalMax: PayFigure | null;
    /** Postings excluded as implausible annual amounts (< $10k or > $1M). */
    excluded: number;
    /** Structured pay in another currency or period (not converted, not counted). */
    otherUnits: number;
  } | null;
}
export interface RegionStat {
  key: string;
  /** Jobs naming the region (or one nested with it). */
  named: number;
  /** Jobs not naming it but listing at least one of its countries. */
  viaCountries: number;
}
export interface JobStats {
  count: number;
  /** Listing date within 24 h / 7 d (includes source update dates where no publication date exists). */
  new24h: number;
  new7d: number;
  newestPostedAt: string | null;
  salary: SalaryStats;
  skills: Counted[];
  roles: Counted[];
  companies: (Counted & { name: string })[];
  /** Strict: jobs that list the country. */
  countries: Counted[];
  /**
   * Jobs that list the country among at most `targetedMax` countries (default 12), i.e. postings
   * aimed at a few markets rather than a long pan-regional list. A subset of `countries`.
   */
  countriesTargeted: Counted[];
  /** Explicitly worldwide jobs, reported separately from countries. */
  worldwide: number;
  regions: RegionStat[];
  /** Jobs with no known eligibility (no countries, regions or worldwide statement). */
  unknownLocation: number;
  seniority: Counted[];
  employmentTypes: Counted[];
  sources: Counted[];
}
export interface StatsOptions {
  now?: number;
  /** Length of each "top" list. */
  top?: number;
  /** Minimum sample for salary figures. */
  minSample?: number;
  /** Longest country list still counted as targeted (default TARGETED_MAX_COUNTRIES). */
  targetedMax?: number;
}
/**
 * A listing naming this many countries or fewer targets them; longer lists ("all of EMEA",
 * 40-country Himalayas lists) make every member eligible but are not aimed at any one of them.
 */
export const TARGETED_MAX_COUNTRIES = 12;

/** Linear-interpolated percentile (type 7) of an ascending array. */
export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const index = (sorted.length - 1) * p;
  const low = Math.floor(index),
    high = Math.ceil(index);
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
}
const median = (values: number[]) =>
  percentile(
    [...values].sort((a, b) => a - b),
    0.5,
  );

function ranked(counts: Map<string, number>, top: number): Counted[] {
  return [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .slice(0, top);
}
function tally(map: Map<string, number>, key: string | undefined) {
  if (key) map.set(key, (map.get(key) ?? 0) + 1);
}

/** Plausible annual USD pay; outside it a posting is excluded (also from JobPosting, seo.ts). */
export const MIN_ANNUAL = 10_000,
  MAX_ANNUAL = 1_000_000;

export function salaryStats(jobs: CatalogJob[], minSample = 10): SalaryStats {
  // Exact ratio: callers round once for display (a pre-rounded share rounds twice: 38.46 % → 0.385 → 39 %).
  const share = (n: number) => (jobs.length ? n / jobs.length : 0);
  let disclosed = 0,
    structured = 0,
    excluded = 0,
    otherUnits = 0;
  const midpoints: number[] = [],
    mins: number[] = [],
    maxes: number[] = [];
  for (const job of jobs) {
    if (job.salary || job.salaryDetails) disclosed++;
    const pay = job.salaryDetails;
    if (!pay) continue;
    structured++;
    if (pay.currency !== 'USD' || pay.period !== 'YEAR') {
      otherUnits++;
      continue;
    }
    const bounds = [pay.min, pay.max].filter((v): v is number => v !== undefined);
    if (bounds.some((v) => v < MIN_ANNUAL || v > MAX_ANNUAL)) {
      excluded++;
      continue;
    }
    if (pay.min !== undefined) mins.push(pay.min);
    if (pay.max !== undefined) maxes.push(pay.max);
    if (pay.min !== undefined && pay.max !== undefined) midpoints.push((pay.min + pay.max) / 2);
  }
  const sorted = midpoints.sort((a, b) => a - b);
  const figure = (values: number[]): PayFigure | null =>
    values.length >= minSample ? { n: values.length, value: Math.round(median(values)) } : null;
  return {
    disclosed: { n: disclosed, share: share(disclosed) },
    structured: { n: structured, share: share(structured) },
    annualUsd:
      sorted.length >= minSample
        ? {
            n: sorted.length,
            p25: Math.round(percentile(sorted, 0.25)),
            median: Math.round(percentile(sorted, 0.5)),
            p75: Math.round(percentile(sorted, 0.75)),
            typicalMin: figure(mins),
            typicalMax: figure(maxes),
            excluded,
            otherUnits,
          }
        : null,
  };
}

/** Deterministic statistics for a job set. Pass primaries only (catalog lists already are). */
export function jobStats(jobs: CatalogJob[], options: StatsOptions = {}): JobStats {
  const now = options.now ?? Date.now();
  const top = options.top ?? 10;
  const targetedMax = options.targetedMax ?? TARGETED_MAX_COUNTRIES;
  const skills = new Map<string, number>(),
    roles = new Map<string, number>(),
    companies = new Map<string, number>(),
    companyNames = new Map<string, Map<string, number>>(),
    countries = new Map<string, number>(),
    targeted = new Map<string, number>(),
    seniority = new Map<string, number>(),
    types = new Map<string, number>(),
    sources = new Map<string, number>();
  const named = new Map<string, number>(),
    via = new Map<string, number>();
  let new24h = 0,
    new7d = 0,
    newest = -Infinity,
    worldwide = 0,
    unknown = 0;
  for (const job of jobs) {
    const posted = Date.parse(job.posted_at);
    if (Number.isFinite(posted)) {
      const age = now - posted;
      if (age >= 0 && age <= DAY) new24h++;
      if (age >= 0 && age <= 7 * DAY) new7d++;
      if (posted > newest) newest = posted;
    }
    for (const skill of job.skills ?? []) tally(skills, skill);
    tally(roles, job.role);
    const company = job.companySlug ?? job.company.toLowerCase();
    tally(companies, company);
    const names = companyNames.get(company) ?? new Map<string, number>();
    tally(names, job.company);
    companyNames.set(company, names);
    for (const code of job.countries ?? []) tally(countries, code);
    if (job.countries && job.countries.length <= targetedMax)
      for (const code of job.countries) tally(targeted, code);
    if (job.worldwide) worldwide++;
    else if (!job.countries?.length && !job.regions?.length) unknown++;
    const namedHere = new Set((job.regions ?? []).flatMap(relatedRegions));
    for (const slug of namedHere) tally(named, slug);
    for (const slug of new Set((job.countries ?? []).flatMap(regionsOfCountry)))
      if (!namedHere.has(slug)) tally(via, slug);
    tally(seniority, job.experience);
    tally(types, job.employmentType);
    tally(sources, job.source);
  }
  const bestName = (key: string) =>
    [...(companyNames.get(key) ?? [])].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
    )[0]?.[0] ?? key;
  return {
    count: jobs.length,
    new24h,
    new7d,
    newestPostedAt: Number.isFinite(newest) ? new Date(newest).toISOString() : null,
    salary: salaryStats(jobs, options.minSample),
    skills: ranked(skills, top),
    roles: ranked(roles, top),
    companies: ranked(companies, top).map((entry) => ({ ...entry, name: bestName(entry.key) })),
    countries: ranked(countries, top),
    countriesTargeted: ranked(targeted, top),
    worldwide,
    regions: REGIONS.map((region) => ({
      key: region.slug,
      named: named.get(region.slug) ?? 0,
      viaCountries: via.get(region.slug) ?? 0,
    })).filter((region) => region.named || region.viaCountries),
    unknownLocation: unknown,
    seniority: ranked(seniority, 10),
    employmentTypes: ranked(types, 10),
    sources: ranked(sources, 20),
  };
}

export interface CountryCounts {
  /** Jobs that list the country (strict). Always `targeted + panRegional`. */
  listed: number;
  /** Of `listed`: the country is one of at most `targetedMax` listed countries. */
  targeted: number;
  /** Of `listed`: the country appears in a longer, pan-regional list. */
  panRegional: number;
  /** The list length used to split `targeted` from `panRegional`. */
  targetedMax: number;
  /** Explicitly worldwide jobs (eligible from anywhere); never included in `listed`. */
  worldwide: number;
  /** Jobs that only name a region containing the country ("Europe" for Germany): maybe eligible. */
  regionOnly: number;
}
/**
 * The three country buckets, disjoint, so a page can say "12 list Germany, 30 worldwide"; `listed`
 * is further split into targeted and pan-regional listings (see TARGETED_MAX_COUNTRIES).
 */
export function countryCounts(
  jobs: CatalogJob[],
  code: string,
  targetedMax = TARGETED_MAX_COUNTRIES,
): CountryCounts {
  const result: CountryCounts = {
    listed: 0,
    targeted: 0,
    panRegional: 0,
    targetedMax,
    worldwide: 0,
    regionOnly: 0,
  };
  const containing = new Set(regionsOfCountry(code));
  for (const job of jobs) {
    if (job.countries?.includes(code)) {
      result.listed++;
      if (job.countries.length <= targetedMax) result.targeted++;
      else result.panRegional++;
    } else if (job.worldwide) result.worldwide++;
    else if (job.regions?.some((slug) => containing.has(slug))) result.regionOnly++;
  }
  return result;
}
