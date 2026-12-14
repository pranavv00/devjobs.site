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

export function facetCounts(
  jobs: CatalogJob[],
  filters: JobFilters,
  now = Date.now(),
): FacetCounts {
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
    if (!failed) result.total++;
    if (counts('skill')) for (const skill of job.skills ?? []) bump(result.skill, skill);
    if (counts('role') && job.role) bump(result.role, job.role);
    if (counts('country')) {
      for (const code of job.countries ?? []) bump(result.country, code);
      if (job.worldwide) result.worldwide++;
    }
    if (counts('region')) {
      if (job.worldwide) result.regionWorldwide++;
      else {
        const named = new Set((job.regions ?? []).flatMap(relatedRegions));
        const via = new Set((job.countries ?? []).flatMap(regionsOfCountry));
        for (const slug of named) result.region[slug].named++;
        for (const slug of via) if (!named.has(slug)) result.region[slug].viaCountries++;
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
    if (counts('days')) {
      const age = now - Date.parse(job.posted_at);
      if (age >= 0)
        for (const days of ['1', '7', '30'])
          if (age <= Number(days) * 86_400_000) result.days[days]++;
    }
    if (counts('timezone')) {
      if (!job.timezones?.length) result.timezoneUnstated++;
      else {
        const key = job.timezones.join(',');
        let options = fits.get(key);
        if (!options) {
          options = TIMEZONE_OFFSETS.filter((offset) => timezoneMatch(job, offset)).map(String);
          fits.set(key, options);
        }
        for (const option of options) bump(result.timezone, option);
      }
    }
  }
  return result;
}
