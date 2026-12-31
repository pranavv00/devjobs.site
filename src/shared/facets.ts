/**
 * Facet counts for a filter sidebar: for every facet, counts per value among jobs that pass all
 * *other* active filters (so selecting "Go" still shows how many Rust jobs there are).
 *
 * Country counts are strict (jobs that list the country); explicitly worldwide jobs are counted
 * once, separately, never added to each country. Regions split into jobs that name the region,
 * jobs that only list countries inside it, and worldwide jobs.
 */
import {
  MIN_PAY_OPTIONS,
  TIMEZONE_OFFSETS,
  annualUsd,
  compileFilters,
  postedTime,
  timezoneMatch,
  type CatalogJob,
  type FilterDimension,
  type JobFilters,
} from './jobs';
import { REGIONS, regionsOfCountry, relatedRegions } from './regions';

export interface RegionFacet {
  /** Names this region (or one nested with it). */
  named: number;
  /** Does not name it but lists at least one country inside it. */
  viaCountries: number;
}
export interface FacetCounts {
  /** Jobs matching every active filter. */
  total: number;
  skill: Record<string, number>;
  role: Record<string, number>;
  /** Strict: jobs that list the country. */
  country: Record<string, number>;
  /** Explicitly worldwide jobs under the other filters (eligible from any country). */
  worldwide: number;
  region: Record<string, RegionFacet>;
  /** Worldwide jobs under the filters other than `region`. */
  regionWorldwide: number;
  experience: Record<string, number>;
  employmentType: Record<string, number>;
  source: Record<string, number>;
  /** Jobs with any salary disclosed. */
  salary: number;
  /** Jobs whose own text says they sponsor visas (`visa=1`). */
  visa: number;
  /** Jobs whose own text offers relocation help (`relocation=1`). */
  relocation: number;
  /** Jobs whose annual USD pay reaches each `MIN_PAY_OPTIONS` value (see `meetsMinPay`). */
  minPay: Record<string, number>;
  /** Posted within N days (1, 7, 30). */
  days: Record<string, number>;
  /** Jobs whose stated time zones fit each offset in `TIMEZONE_OFFSETS`, keyed `String(offset)`. */
  timezone: Record<string, number>;
  /** Jobs that state no time zones (they pass the time zone filter unless `tz_only=1`). */
  timezoneUnstated: number;
}

const DIMENSIONS: FilterDimension[] = [
  'query',
  'location',
  'experience',
  'employmentType',
  'source',
  'salary',
  'visa',
  'relocation',
  'days',
  'skill',
  'role',
  'country',
  'region',
  'timezone',
  'minPay',
];
const bump = (record: Record<string, number>, key: string) => {
  record[key] = (record[key] ?? 0) + 1;
};

/**
 * Per-listing facet keys that depend only on the listing, remembered per listing object.
 *
 * Why: facetCounts walks every listing (~5.5k) on every /jobs request. Rebuilding two Sets of
 * region slugs and joining the time zone list per listing per request was close to half of the
 * function's CPU time, and /jobs runs on a Worker plan with a 10 ms CPU budget per request.
 * Listing objects live for the whole isolate (catalog.ts), so these are computed once.
 *
 * Safety: an entry is reused only while the listing still holds the very same `regions`,
 * `countries` and `timezones` arrays (reference equality); a rebuilt or edited record is
 * recomputed. The counts are identical to computing the values inline.
 */
interface FacetKeys {
  regions: CatalogJob['regions'];
  countries: CatalogJob['countries'];
  timezones: CatalogJob['timezones'];
  /** Regions the listing names, plus every region nested in or containing them. */
  named: readonly string[];
  /** Regions reached only through a listed country (never also in `named`). */
  viaCountries: readonly string[];
  /** `timezones` joined with commas: the cache key for which offset options a list fits. */
  timezoneKey: string;
}
const facetKeyCache = new WeakMap<object, FacetKeys>();
function facetKeys(job: CatalogJob): FacetKeys {
  const cached = facetKeyCache.get(job);
  if (
    cached &&
    cached.regions === job.regions &&
    cached.countries === job.countries &&
    cached.timezones === job.timezones
  )
    return cached;
  const named = new Set((job.regions ?? []).flatMap(relatedRegions));
  const via = new Set((job.countries ?? []).flatMap(regionsOfCountry));
  const keys: FacetKeys = {
    regions: job.regions,
    countries: job.countries,
    timezones: job.timezones,
    named: [...named],
    viaCountries: [...via].filter((slug) => !named.has(slug)),
    timezoneKey: (job.timezones ?? []).join(','),
  };
  facetKeyCache.set(job, keys);
  return keys;
}

/** Days the "posted within" facet counts, in the order the result has always listed them. */
const DAY_OPTIONS = ['1', '7', '30'] as const;
function postedWithin(age: number, days: string): boolean {
  return age <= Number(days) * 86_400_000;
}

/**
 * Memo of recent facet results, per catalog array, for searches without a "posted within" filter.
 *
 * Why: every /jobs view (plain, paged, sorted, filtered) counts facets over all ~5.5k listings,
 * about 10 ms of CPU, while the Worker plan allows 10 ms per request. Most views repeat the same
 * few filter sets. Without `days`, every filter predicate is independent of the clock (see
 * compileFilters), so all counts except the "posted within" ones depend only on the listings and
 * the filters and can be reused. The "posted within" counts are always recomputed for the
 * request's own `now` from the remembered list of fully matching listings (cheap).
 *
 * Assumptions (hold for the server catalog, see catalog.ts): a catalog array and its listings are
 * not changed after they are first counted; a new catalog is a new array. Callers that edit
 * listings in place and count again with the same array would need to pass a new array.
 * Results are deep copies, so a caller changing one can never alter another request's counts.
 */
const MEMO_SIZE = 32;
const memo = new WeakMap<
  CatalogJob[],
  Map<string, { counts: FacetCounts; matching: CatalogJob[] }>
>();

export function facetCounts(
  jobs: CatalogJob[],
  filters: JobFilters,
  now = Date.now(),
): FacetCounts {
  // With a "posted within" filter the match itself depends on `now`: no reuse.
  if (filters.days) return countFacets(jobs, filters, now).counts;
  // `sort` never changes counts; everything else in `filters` is part of the key.
  const key = JSON.stringify({ ...filters, sort: '' });
  let recent = memo.get(jobs);
  if (!recent) memo.set(jobs, (recent = new Map()));
  let entry = recent.get(key);
  if (entry) {
    // Mark as most recently used (Map keeps insertion order; the oldest key is evicted first).
    recent.delete(key);
  } else {
    entry = countFacets(jobs, filters, now);
    if (recent.size >= MEMO_SIZE) recent.delete(recent.keys().next().value!);
  }
  recent.set(key, entry);
  const counts = structuredClone(entry.counts);
  // Same rule as the loop in countFacets: listings matching every active filter, by age now.
  counts.days = Object.fromEntries(DAY_OPTIONS.map((days) => [days, 0]));
  for (const job of entry.matching) {
    const age = now - postedTime(job);
    if (age >= 0) for (const days of DAY_OPTIONS) if (postedWithin(age, days)) counts.days[days]++;
  }
  return counts;
}

/**
 * One pass over every listing. Also returns the listings that match every active filter (the
 * ones the "posted within" facet counts when `days` is not itself a filter), for facetCounts.
 */
function countFacets(
  jobs: CatalogJob[],
  filters: JobFilters,
  now: number,
): { counts: FacetCounts; matching: CatalogJob[] } {
  const matching: CatalogJob[] = [];
  const predicates = compileFilters(filters, now);
  const active = DIMENSIONS.filter((dimension) => predicates[dimension]);
  const result: FacetCounts = {
    total: 0,
    skill: {},
    role: {},
    country: {},
    worldwide: 0,
    region: Object.fromEntries(REGIONS.map((r) => [r.slug, { named: 0, viaCountries: 0 }])),
    regionWorldwide: 0,
    experience: {},
    employmentType: {},
    source: {},
    salary: 0,
    visa: 0,
    relocation: 0,
    minPay: Object.fromEntries(MIN_PAY_OPTIONS.map((min) => [min, 0])),
    days: { '1': 0, '7': 0, '30': 0 },
    timezone: {},
    timezoneUnstated: 0,
  };
  // Many listings repeat the same offset list, so which options it fits is worked out once.
  const fits = new Map<string, string[]>();
  for (const job of jobs) {
    // Which active filters does this job fail? Two or more failures exclude it from every facet.
    let failed: FilterDimension | undefined;
    let failures = 0;
    for (const dimension of active) {
      if (!predicates[dimension]!(job)) {
        failed = dimension;
        if (++failures > 1) break;
      }
    }
    if (failures > 1) continue;
    const counts = (dimension: FilterDimension) => !failed || failed === dimension;
    if (!failed) {
      result.total++;
      matching.push(job);
    }
    if (counts('skill')) for (const skill of job.skills ?? []) bump(result.skill, skill);
    if (counts('role') && job.role) bump(result.role, job.role);
    if (counts('country')) {
      for (const code of job.countries ?? []) bump(result.country, code);
      if (job.worldwide) result.worldwide++;
    }
    if (counts('region')) {
      if (job.worldwide) result.regionWorldwide++;
      else {
        const { named, viaCountries } = facetKeys(job);
        for (const slug of named) result.region[slug].named++;
        for (const slug of viaCountries) result.region[slug].viaCountries++;
      }
    }
    if (counts('experience') && job.experience) bump(result.experience, job.experience);
    if (counts('employmentType') && job.employmentType)
      bump(result.employmentType, job.employmentType);
    if (counts('source')) bump(result.source, job.source);
    if (counts('minPay')) {
      // Same rule as meetsMinPay, with annualUsd worked out once for all thresholds.
      const usd = annualUsd(job);
      if (usd !== undefined)
        for (const min of MIN_PAY_OPTIONS) if (usd >= Number(min)) result.minPay[min]++;
    }
    if (counts('salary') && job.salary) result.salary++;
    if (counts('visa') && job.visa === 'offered') result.visa++;
    if (counts('relocation') && job.relocation) result.relocation++;
    if (counts('days')) {
      const age = now - postedTime(job);
      if (age >= 0)
        for (const days of DAY_OPTIONS) if (postedWithin(age, days)) result.days[days]++;
    }
    if (counts('timezone')) {
      if (!job.timezones?.length) result.timezoneUnstated++;
      else {
        const key = facetKeys(job).timezoneKey;
        let options = fits.get(key);
        if (!options) {
          options = TIMEZONE_OFFSETS.filter((offset) => timezoneMatch(job, offset)).map(String);
          fits.set(key, options);
        }
        for (const option of options) bump(result.timezone, option);
      }
    }
  }
  return { counts: result, matching };
}

/**
 * The two counts on the "Named or worldwide" / "Named only" switch shown once a country is
 * selected on /jobs: how many results each choice gives.
 *
 * `counts` must be `facetCounts(jobs, filters, now)` for the same arguments.
 *
 * Why this is not simply `named + counts.worldwide`: with a region selected too and "Named only"
 * on (`country`, `region` and `strict` together), an explicitly worldwide listing fails both the
 * country filter and the region filter. A listing that fails two filters is left out of every
 * facet (see countFacets), so `counts.worldwide` is 0 there and "Named or worldwide" showed the
 * same number as "Named only" (255 instead of 461 for Germany + Europe on Dec 31 2026).
 *
 * In that one case the worldwide listings are counted here directly: worldwide listings that pass
 * every filter other than the place ones. That is exactly what the visitor gets on top of the
 * named listings when they pick "Named or worldwide" (a worldwide listing passes the country and
 * region filters once "Named only" is off). Only the worldwide listings are tested (about 200 of
 * 5,000), so this costs a fraction of a millisecond; a second facetCounts pass would cost several,
 * and /jobs has a 10 ms CPU budget. Every other case uses `counts` as before.
 */
export function countryStrictCounts(
  jobs: CatalogJob[],
  filters: JobFilters,
  counts: FacetCounts,
  now = Date.now(),
): { named: number; withWorldwide: number } {
  const named = filters.country ? (counts.country[filters.country] ?? 0) : 0;
  let worldwide = counts.worldwide;
  if (filters.strict && filters.region) {
    const others = Object.values(
      compileFilters({ ...filters, country: undefined, region: undefined, strict: undefined }, now),
    );
    worldwide = 0;
    for (const job of jobs) if (job.worldwide && others.every((passes) => passes(job))) worldwide++;
  }
  return { named, withWorldwide: named + worldwide };
}
