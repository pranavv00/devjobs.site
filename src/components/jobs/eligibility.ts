/**
 * Server-only: "where can I work from" in words, from the facts the source gave. Imports the
 * country table, so keep it out of client components (rows use `displayLocation` instead).
 */
import type { Job } from '@/shared/jobs';
import { countryByCode } from '@/shared/locations';
import { regionLabel } from '@/shared/regions';
import { listSummary, timezoneSpans } from './format';

export interface EligibilityView {
  /** Short answer for the facts strip ("Worldwide", "United States, Canada and 12 more"). */
  summary: string;
  /** Country names, in the source's order. */
  countries: string[];
  /** Regions the listing names (never expanded into countries). */
  regions: string[];
  worldwide: boolean;
  /** Readable time-zone spans from the source, if any. */
  timezones: string[];
  /** The location text exactly as the source wrote it. */
  asWritten: string;
  /** Nothing structured is known; only the raw text (if any). */
  unknown: boolean;
  /** The source's country list is known to stop at a fixed length; there may be more. */
  capped: boolean;
  /** The raw text says nothing the country list does not (it is that list). */
  asWrittenRedundant: boolean;
}

export function countryName(code: string): string {
  return countryByCode(code)?.name ?? code;
}

export function eligibilityView(
  job: Pick<
    Job,
    'location' | 'locationLabel' | 'countries' | 'regions' | 'worldwide' | 'timezoneRestrictions'
  >,
): EligibilityView {
  const countries = (job.countries ?? []).map(countryName);
  const regions = (job.regions ?? []).map(regionLabel);
  const worldwide = Boolean(job.worldwide);
  const places = [...regions, ...countries];
  const capped = /\d\+ countries/.test(job.locationLabel ?? '');
  // Long lists read better as the short label rows use ("Americas · 40+ countries").
  const summary = worldwide
    ? 'Worldwide'
    : places.length > 3 && job.locationLabel
      ? job.locationLabel
      : places.length
        ? listSummary(places)
        : 'Not specified';
  const names = new Set(countries.map((name) => name.toLowerCase()));
  const parts = job.location
    .split(/\s*[,;]\s*/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const asWrittenRedundant =
    countries.length >= 4 &&
    parts.filter((part) => names.has(part)).length >= Math.ceil(parts.length * 0.8);
  return {
    summary,
    countries,
    regions,
    worldwide,
    timezones: timezoneSpans(job.timezoneRestrictions ?? []),
    asWritten: job.location.trim(),
    unknown: !worldwide && !places.length,
    capped,
    asWrittenRedundant,
  };
}
