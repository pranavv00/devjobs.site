/**
 * Landing-page system: every threshold and every word of static vocabulary in one place.
 *
 * Nothing here lists pages. Which pages exist is decided by `hubs.ts` from the live catalog on each
 * refresh; this file only holds the rules (named constants, each covered by tests/hubs.test.ts) and
 * the small fixed vocabulary the rules need (level and employment-type facets, reserved words).
 */
import type { CatalogJob } from './jobs';

// ---------------------------------------------------------------------------------------------
// Prerendering

/**
 * Single-facet landing pages, salary pages, the index pages and feeds are always prerendered.
 * Combination and company pages (about 1,500 of them, roughly 850 MB of prerender output) render
 * on demand instead, because every prerendered page is uploaded again on each twice-daily refresh.
 * Build with DEVJOBS_PRERENDER=all to prerender those too.
 */
export function prerenderEveryHub(): boolean {
  return process.env.DEVJOBS_PRERENDER === 'all';
}

// ---------------------------------------------------------------------------------------------
// Thresholds

/** A single-facet page (skill, role, level, type, place) is indexable from this many live jobs. */
export const INDEX_MIN_JOBS = 10;
/** Below this a single-facet page does not exist (404). From here to INDEX_MIN_JOBS − 1 it is noindex. */
export const EXIST_MIN_JOBS = 3;
/** A combination page (skill or role × level or place) exists only with this many jobs… */
export const COMBO_MIN_JOBS = 8;
/** …from at least this many distinct companies. Otherwise it is a 404. */
export const COMBO_MIN_COMPANIES = 3;
/** A company page exists for every company with a live developer job; indexable from this many. */
export const COMPANY_INDEX_MIN_JOBS = 3;
/** A salary page exists when at least this many postings state usable annual USD pay. */
export const SALARY_PAGE_MIN_SAMPLE = 15;
/** Smallest sample for any pay figure shown on a page (median, quartiles). */
export const PAY_MIN_SAMPLE = 10;
/**
 * A page whose job set overlaps a larger page's by at least this Jaccard share says nothing the
 * larger page does not; it stays reachable but is noindex (e.g. EMEA vs Europe).
 */
export const NEAR_DUPLICATE_SHARE = 0.9;
/** Most countries a listing may name and still count as targeting each of them (stats.ts). */
export { TARGETED_MAX_COUNTRIES } from './stats';

// ---------------------------------------------------------------------------------------------
// Page furniture sizes

/** Listings shown on a landing page (best by recency and quality). */
export const LANDING_LIST_SIZE = 25;
/** At most this many listings per company in a landing page's list, so one employer cannot fill it. */
export const LIST_MAX_PER_COMPANY = 3;
/** Items per landing-page RSS feed. */
export const FEED_ITEMS = 50;
/** Sitemap protocol limit per file. */
export const SITEMAP_MAX_URLS = 50_000;
/** Title length the templates aim for (the "| DevJobs" suffix is added by the layout). */
export const TITLE_MAX = 60;
/** Description length the templates aim for. */
export const DESCRIPTION_MAX = 160;

// ---------------------------------------------------------------------------------------------
// Vocabulary

export interface FacetValue {
  slug: string;
  /** Short label for links: "Senior". */
  label: string;
  /** Adjective used in headings: "Remote senior developer jobs". */
  adjective: string;
  /** Query string of the equivalent /jobs search. */
  search: string;
  test: (job: CatalogJob) => boolean;
}

/** Seniority pages (`experience` field, see signals.ts). */
export const LEVELS: readonly FacetValue[] = [
  {
    slug: 'senior',
    label: 'Senior',
    adjective: 'senior',
    search: 'experience=senior',
    test: (job) => job.experience === 'senior',
  },
  {
    slug: 'lead',
    label: 'Lead & staff',
    adjective: 'lead and staff',
    search: 'experience=lead',
    test: (job) => job.experience === 'lead',
  },
  {
    slug: 'junior',
    label: 'Junior & entry level',
    adjective: 'junior',
    search: 'experience=junior',
    test: (job) => job.experience === 'junior',
  },
];

/** Employment-type pages (`employmentType`; internships also by detected seniority). */
export const TYPES: readonly FacetValue[] = [
  {
    slug: 'contract',
    label: 'Contract',
    adjective: 'contract',
    search: 'type=CONTRACTOR',
    test: (job) => job.employmentType === 'CONTRACTOR',
  },
  {
    slug: 'part-time',
    label: 'Part-time',
    adjective: 'part-time',
    search: 'type=PART_TIME',
    test: (job) => job.employmentType === 'PART_TIME',
  },
  {
    slug: 'internship',
    label: 'Internships',
    adjective: 'intern',
    search: 'type=INTERN',
    test: (job) => job.employmentType === 'INTERN' || job.experience === 'intern',
  },
];

/** First-segment words under /remote-jobs that are not facets. */
export const RESERVED_SEGMENTS = ['in', 'worldwide'] as const;

/**
 * Every first segment of /remote-jobs/{slug} comes from one namespace. When two families claim the
 * same slug, the earlier family here wins and the later one gets no page under that slug. The test
 * suite proves that no collision exists in the current vocabulary.
 */
export const NAMESPACE_PRECEDENCE = ['reserved', 'level', 'type', 'role', 'skill'] as const;
/** Same rule for /remote-jobs/in/{place}: countries win over regions. */
export const PLACE_PRECEDENCE = ['country', 'region'] as const;

/** Technology labels that are common nouns and read in lower case mid-sentence. */
export const LOWERCASE_TECH = new Set(['machine-learning']);
/** Role labels whose first word is a proper noun and keeps its capital mid-sentence. */
export const PROPER_ROLE_WORDS = new Set(['Android']);
/** How regions read after "in": "in the Nordics", "in the DACH region". */
export const REGION_PHRASES: Readonly<Record<string, string>> = {
  americas: 'the Americas',
  eu: 'the European Union',
  dach: 'the DACH region',
  nordics: 'the Nordics',
  'middle-east': 'the Middle East',
  mena: 'the MENA region',
  emea: 'the EMEA region',
  apac: 'the APAC region',
};
/** Country names that take "the" after "in". */
export const COUNTRY_WITH_ARTICLE =
  /(?:States|Kingdom|Republic|Emirates|Islands|Netherlands|Philippines|Bahamas|Gambia|Vatican City)$/;
