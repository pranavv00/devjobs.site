import { COUNTRY_CODES, inRegion, isRegionSlug, regionsRelated } from './regions';
import { resolveTech, roleLabel, techLabel } from './vocabulary';
import type { VisaSponsorship } from './visa';

/** Structured pay exactly as the source provided it. Never converted or annualised. */
export interface SalaryDetails {
  min?: number;
  max?: number;
  currency: string;
  period: string;
}
/** Compact, serializable records used by both frontends. */
export interface JobSummary {
  id: string;
  slug: string;
  title: string;
  company: string;
  url: string;
  source: string;
  posted_at: string;
  /** The discovery date is an update date only when the source omits publication time. */
  dateKind?: 'updated';
  salary: string;
  location: string;
  tags: string[];
  excerpt: string;
  experience: string;
  employmentType: string;
  archived: boolean;
  /** https URL of the employer logo; omitted when the source has none. */
  companyLogo?: string;
  /** Technology slugs (see taxonomy.ts), strongest evidence first. */
  skills?: string[];
  /** Primary role slug (see taxonomy.ts). */
  role?: string;
  /** ISO-2 countries the source or the listing's own location text names. */
  countries?: string[];
  /** The listing explicitly says it is open worldwide. */
  worldwide?: boolean;
  /** Posting language (two letters), only when it is clearly not English. */
  lang?: string;
  /** Short card label when it differs from `location`; read it through `displayLocation`. */
  locationLabel?: string;
}
/**
 * Server-side catalog facts, present on `Job` and `IndexedJob` but not on browser summaries.
 * All optional so hand-built summaries (tests, saved jobs) remain valid filter input.
 */
export interface JobFacts {
  /** Region slugs the location text names (never expanded into countries). */
  regions?: string[];
  /** How `countries` are known: source field, parsed from the listing's text, or both. */
  geo?: 'source' | 'parsed' | 'mixed';
  /** Deterministic 0–100 curation score (signals.ts); never used to hide jobs. */
  quality?: number;
  /** Canonical company key / URL slug (companies.ts). */
  companySlug?: string;
  salaryDetails?: SalaryDetails;
  /** Cross-source duplicate group id; members share company, title and eligibility. */
  dupGroup?: string;
  /** Preference within the duplicate group (0 = best). */
  dupRank?: number;
  /** Runtime: slug of the listing shown in place of this duplicate. */
  duplicateOf?: string;
  /** Runtime: other sources carrying this primary listing. */
  alsoListedOn?: string[];
  /** UTC offsets in hours the employer accepts (from `timezoneRestrictions`), ascending. */
  timezones?: number[];
  /** What the listing's own text says about visa sponsorship (visa.ts); absent when silent. */
  visa?: VisaSponsorship;
  /** The listing's own text offers relocation help (visa.ts). */
  relocation?: true;
}
export interface Job extends JobSummary, JobFacts {
  description: string;
  validThrough?: string;
  applicantCountries: string[];
  applyUrl?: string;
  lastSeenAt?: string;
  /** Last time the listing was seen in its source feed or verified open at the source. */
  lastConfirmedOpen?: string;
  firstSeenAt?: string;
  timezoneRestrictions?: string[];
  sourceEmploymentType?: string;
  experienceLevel?: string;
  companyUrl?: string;
  categories?: string[];
  allowSyndication?: boolean;
  /**
   * The listing's sentence that set `visa` (visa.ts), quoted on the job page. Detail records
   * only: worked out at build time so the page never runs the patterns on the Worker.
   */
  visaQuote?: string;
}
/** Anything the filters, facets and statistics accept: summaries, index records, full jobs. */
export type CatalogJob = JobSummary & JobFacts;

/** Explicit selection keeps rich source metadata and full descriptions off listing payloads. */
export function toSummary(job: JobSummary): JobSummary {
  const {
    id,
    slug,
    title,
    company,
    url,
    source,
    posted_at,
    dateKind,
    salary,
    location,
    tags,
    excerpt,
    experience,
    employmentType,
    archived,
    companyLogo,
    skills,
    role,
    countries,
    worldwide,
    lang,
    locationLabel,
  } = job;
  return {
    id,
    slug,
    title,
    company,
    url,
    source,
    posted_at,
    ...(dateKind ? { dateKind } : {}),
    salary,
    location,
    tags,
    excerpt,
    experience,
    employmentType,
    archived,
    ...(companyLogo ? { companyLogo } : {}),
    ...(skills?.length ? { skills } : {}),
    ...(role ? { role } : {}),
    ...(countries?.length ? { countries } : {}),
    ...(worldwide ? { worldwide } : {}),
    ...(lang ? { lang } : {}),
    ...(locationLabel ? { locationLabel } : {}),
  };
}
/** Short location for cards: the normalised label when one exists, else the source text. */
export function displayLocation(job: Pick<JobSummary, 'location' | 'locationLabel'>): string {
  return job.locationLabel || job.location;
}
export const DAY = 86_400_000;
export const MAX_JOB_AGE_DAYS = 30;
export const SKILLS = [
  'React',
  'TypeScript',
  'JavaScript',
  'Python',
  'Node.js',
  'Go',
  'Java',
  'Rust',
  'C++',
  'C#',
  '.NET',
  'PHP',
  'Ruby',
  'SQL',
  'AWS',
  'Docker',
  'Kubernetes',
  'Swift',
  'Kotlin',
  'Flutter',
  'Machine learning',
] as const;
export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
/** Preserve URL-derived identifiers so saved jobs survive the upgrade. */
export function stableId(url: string): string {
  let hash = 0;
  for (let i = 0; i < url.length; i++) hash = ((hash << 5) - hash + url.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(16).padStart(8, '0');
}
export function generateJobSlug(job: Pick<JobSummary, 'title' | 'company' | 'id'>): string {
  return `${slugify(`${job.title}-${job.company}`).slice(0, 140) || 'role'}-${job.id}`;
}
export function legacyJobSlug(job: Pick<JobSummary, 'title' | 'company'>): string {
  return `${job.title}-${job.company}`
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}
/**
 * Characters that belong to a word, for whole-word matching, written as the inside of a regex
 * character class. A term only matches when the characters right before and after it are NOT one
 * of these. In order:
 * - a-z and 0-9 (the pattern is case-insensitive, so A-Z too);
 * - accented Latin letters: ª º, À-Ö, Ø-ö, ø-ɏ (Latin-1 and Latin Extended-A/B, e.g. é ô ß ł ı)
 *   and Ḁ-ỿ (Latin Extended Additional, e.g. Vietnamese ế);
 * - combining accents U+0300-U+036F, for text stored as "e" + a separate accent. U+0345 is left
 *   out on purpose: it is a Greek mark and would make Greek iota a word character.
 *
 * Why not just a-z0-9: accented letters then counted as word breaks, so the one-letter skills
 * matched inside country names. Searching "c" returned every listing open to "Côte d'Ivoire" (the
 * "C" before "ô") and "r" every listing open to "Réunion"; "union" matched "Réunion" too.
 *
 * For plain ASCII text this is the same set as before, so nothing changes there. Other scripts
 * (Greek, Cyrillic, Thai, CJK...) and emoji are deliberately left as they were, not word
 * characters, so a term next to them or inside them keeps matching.
 *
 * Why explicit ranges and not \p{Script=Latin} with the "u" flag: that reads nicer, but V8 takes
 * about 0.37 ms to compile each new pattern with it, against 0.06 ms with these ranges and 0.03 ms
 * with plain a-z0-9 (Node 22, Dec 31 2026). A pattern is compiled once per distinct search word
 * (termCache), and /jobs has a 10 ms CPU budget per request on the Worker.
 */
const WORD_CHARS =
  'a-z0-9\\u00aa\\u00ba\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u024f\\u1e00-\\u1eff\\u0300-\\u0344\\u0346-\\u036f';
// Compiled once per distinct term; matching runs per job × term on every filter call.
const termCache = new Map<string, RegExp>();
function termPattern(term: string): RegExp | undefined {
  let pattern = termCache.get(term);
  if (!pattern) {
    const escaped = term.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!escaped) return undefined;
    // "+" and "#" after the term also block a match, so "C" does not match "C++" or "C#".
    pattern = new RegExp(`(?:^|[^${WORD_CHARS}])${escaped}(?=$|[^${WORD_CHARS}+#])`, 'i');
    if (termCache.size >= 512) termCache.clear();
    termCache.set(term, pattern);
  }
  return pattern;
}
export function matchesTerm(text: string, term: string): boolean {
  return termPattern(term)?.test(text) ?? false;
}
/**
 * The visitor's skills (as saved, in their order) that a listing matches. A term naming
 * a known technology ("Go", "golang", "k8s") matches the listing's taxonomy skills, which already
 * weigh title, tags and description evidence. Other terms, and listings without detected skills,
 * fall back to a whole-word match in the title, tags and skill labels. Excerpts are not used (not
 * in the index).
 */
export function matchedSkills(job: JobSummary, skills: string[]): string[] {
  let text: string | undefined;
  return skills.filter((term) => {
    const slug = resolveTech(term);
    if (slug && job.skills?.length) return job.skills.includes(slug);
    text ??= `${job.title} ${job.tags.join(' ')} ${(job.skills ?? []).map(techLabel).join(' ')}`;
    return matchesTerm(text, term);
  });
}
/** Share (0–100) of the visitor's skills a listing matches; ranks "For you". See matchedSkills. */
export function matchScore(job: JobSummary, skills: string[]): number {
  if (!skills.length) return 0;
  return Math.round((matchedSkills(job, skills).length / skills.length) * 100);
}
export interface JobFilters {
  query: string;
  location: string;
  experience: string;
  employmentType: string;
  days: string;
  salary: boolean;
  source: string;
  sort: string;
  /** Technology slug (`skill=go`). */
  skill?: string;
  /** Role slug (`role=backend`). */
  role?: string;
  /** ISO-2 code (`country=DE`). Matches listed-or-worldwide unless `strict`. */
  country?: string;
  /** Region slug (`region=europe`). Matches named-or-member-country-or-worldwide unless `strict`. */
  region?: string;
  /** `strict=1`: only jobs that explicitly list the country/region; excludes worldwide jobs. */
  strict?: boolean;
  /** The visitor's UTC offset in hours (`tz=5.5`). See `timezoneMatch`. */
  tz?: number;
  /** `tz_only=1`: with `tz`, hide listings that state no time zones. */
  tzOnly?: boolean;
  /**
   * `min_pay=100000`: only listings whose stated annual USD pay reaches this amount (see
   * `meetsMinPay`). One of `MIN_PAY_OPTIONS`, kept as a string like `days` so the generic facet
   * controls on /jobs can edit it.
   */
  minPay?: string;
  /**
   * `visa=1`: only listings whose own text says they sponsor visas (`visa: 'offered'`). Kept as
   * '1' or absent, like `minPay`, so the generic facet controls on /jobs can edit it.
   */
  visa?: string;
  /** `relocation=1`: only listings whose own text offers relocation help. */
  relocation?: string;
}
export const DEFAULT_FILTERS: JobFilters = {
  query: '',
  location: '',
  experience: '',
  employmentType: '',
  days: '',
  salary: false,
  source: '',
  sort: 'newest',
};
export const SORTS = ['newest', 'company', 'salary'] as const;
/**
 * Thresholds offered by the minimum pay filter (annual USD). A fixed list keeps URLs few and
 * cacheable and lets the sidebar show a count for each. Add a value here to offer it everywhere.
 */
export const MIN_PAY_OPTIONS = ['50000', '80000', '100000', '150000', '200000'] as const;
/**
 * Whether a listing's stated pay reaches `min` US dollars a year.
 *
 * Uses `annualUsd`, the same number the "Highest pay" sort ranks by: structured USD pay per year,
 * the top of the range when there is one (a $90k–$120k listing reaches $100k), with source
 * outliers excluded. Other currencies, hourly or monthly pay and salary text without structured
 * numbers never match: nothing is converted or estimated, as everywhere else on the site.
 */
export function meetsMinPay(job: CatalogJob, min: number): boolean {
  const usd = annualUsd(job);
  return usd !== undefined && usd >= min;
}
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
/**
 * A UTC offset in hours ("5.5", "-3.5", "+9", "5.75"), whole quarter hours between −12 and +14.
 * Anything else (empty, out of range, "IST", "5:30") is undefined so the filter is ignored.
 */
export function parseOffset(raw: string | null | undefined): number | undefined {
  const value = (raw ?? '').trim();
  if (!/^[+-]?\d{1,2}(?:\.\d{1,2})?$/.test(value)) return undefined;
  const hours = Number(value);
  if (hours < -12 || hours > 14 || !Number.isInteger(hours * 4)) return undefined;
  return hours === 0 ? 0 : hours; // never -0
}
/** Source offsets ("-5", "5.5", "14") as unique, sorted numbers; malformed values are dropped. */
export function parseOffsets(values: readonly string[] | undefined): number[] {
  const offsets = new Set<number>();
  for (const value of values ?? []) {
    const hours = parseOffset(value);
    if (hours !== undefined) offsets.add(hours);
  }
  return [...offsets].sort((a, b) => a - b);
}
/** Offsets in use somewhere in the world, offered by the time zone filter (−12 to +14). */
export const TIMEZONE_OFFSETS: readonly number[] = [
  -12, -11, -10, -9.5, -9, -8, -7, -6, -5, -4, -3.5, -3, -2, -1, 0, 1, 2, 3, 3.5, 4, 4.5, 5, 5.5,
  5.75, 6, 6.5, 7, 8, 8.75, 9, 9.5, 10, 10.5, 11, 12, 12.75, 13, 14,
];
/** A listing fits a visitor when one of its stated offsets is within this many hours of theirs. */
export const TIMEZONE_TOLERANCE_HOURS = 1;
/**
 * Whether a listing accepts the visitor's offset: one of its stated offsets is within
 * `TIMEZONE_TOLERANCE_HOURS` of it on the 24-hour clock (so UTC−10 and UTC+14, the same working
 * hours a day apart, match). `undefined` when the listing states no time zones.
 */
export function timezoneMatch(job: CatalogJob, offset: number): boolean | undefined {
  if (!job.timezones?.length) return undefined;
  return job.timezones.some((stated) => {
    const gap = Math.abs(stated - offset) % 24;
    return Math.min(gap, 24 - gap) <= TIMEZONE_TOLERANCE_HOURS;
  });
}

export function filtersFromParams(params: URLSearchParams): JobFilters {
  const slug = (key: string) => {
    const value = (params.get(key) || '').trim().toLowerCase();
    return SLUG.test(value) ? value : '';
  };
  const country = (params.get('country') || '').trim().toUpperCase();
  const sort = params.get('sort') || '';
  const filters: JobFilters = {
    query: (params.get('q') || '').slice(0, 150),
    location: (params.get('location') || '').trim().slice(0, 100),
    experience: ['junior', 'mid', 'senior', 'lead', 'intern'].includes(
      params.get('experience') || '',
    )
      ? params.get('experience')!
      : '',
    employmentType: [
      'FULL_TIME',
      'PART_TIME',
      'CONTRACTOR',
      'INTERN',
      'TEMPORARY',
      'VOLUNTEER',
      'OTHER',
    ].includes(params.get('type') || '')
      ? params.get('type')!
      : '',
    days: ['1', '7', '30'].includes(params.get('days') || '') ? params.get('days')! : '',
    salary: params.get('salary') === '1',
    source: (params.get('source') || '').slice(0, 50),
    sort: (SORTS as readonly string[]).includes(sort) ? sort : 'newest',
  };
  // New facets are added only when present so pre-existing filter objects round-trip unchanged.
  if (slug('skill')) filters.skill = slug('skill');
  if (slug('role')) filters.role = slug('role');
  // Only places the site knows. A well-formed but unknown value (`region=foo`, `country=ZZ`) used
  // to be applied: /jobs then read "jobs you can apply to from foo" (only worldwide jobs matched),
  // the sidebar had no option for it, and the next filter change silently dropped it.
  if (COUNTRY_CODES.has(country)) filters.country = country;
  if (isRegionSlug(slug('region'))) filters.region = slug('region');
  if (params.get('strict') === '1' && (filters.country || filters.region)) filters.strict = true;
  // Only real-world offsets, so the select always has the chosen value as an option.
  const tz = parseOffset(params.get('tz'));
  if (tz !== undefined && TIMEZONE_OFFSETS.includes(tz)) {
    filters.tz = tz;
    if (params.get('tz_only') === '1') filters.tzOnly = true;
  }
  const minPay = params.get('min_pay') ?? '';
  if ((MIN_PAY_OPTIONS as readonly string[]).includes(minPay)) filters.minPay = minPay;
  if (params.get('visa') === '1') filters.visa = '1';
  if (params.get('relocation') === '1') filters.relocation = '1';
  return filters;
}
export function filtersToParams(filters: JobFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.query.trim()) params.set('q', filters.query.trim());
  if (filters.location.trim()) params.set('location', filters.location.trim());
  if (filters.experience) params.set('experience', filters.experience);
  if (filters.employmentType) params.set('type', filters.employmentType);
  if (filters.days) params.set('days', filters.days);
  if (filters.salary) params.set('salary', '1');
  if (filters.source) params.set('source', filters.source);
  if (filters.skill) params.set('skill', filters.skill);
  if (filters.role) params.set('role', filters.role);
  if (filters.country) params.set('country', filters.country);
  if (filters.region) params.set('region', filters.region);
  if (filters.strict && (filters.country || filters.region)) params.set('strict', '1');
  if (filters.tz !== undefined) {
    params.set('tz', String(filters.tz));
    if (filters.tzOnly) params.set('tz_only', '1');
  }
  if (filters.minPay) params.set('min_pay', filters.minPay);
  if (filters.visa) params.set('visa', '1');
  if (filters.relocation) params.set('relocation', '1');
  if (filters.sort !== 'newest') params.set('sort', filters.sort);
  return params;
}

// Lowercased search text per listing, built once and reused across requests. Keyed by slug and
// validated against the source fields so edited or re-created records never read stale text.
// Covers title, company, skill and role labels, tags and location; excerpts are deliberately
// excluded so index records (no excerpt) and full records (with one) search identically.
interface Haystack {
  title: string;
  company: string;
  location: string;
  locationLabel?: string;
  role?: string;
  tags: string[];
  skills?: string[];
  text: string;
}
const sameList = (a: string[] | undefined, b: string[] | undefined) =>
  a === b || (a ?? []).join('\u0000') === (b ?? []).join('\u0000');
const haystacks = new Map<string, Haystack>();
export function searchText(job: JobSummary): string {
  const cached = haystacks.get(job.slug);
  if (
    cached &&
    cached.title === job.title &&
    cached.company === job.company &&
    cached.location === job.location &&
    cached.locationLabel === job.locationLabel &&
    cached.role === job.role &&
    sameList(cached.tags, job.tags) &&
    sameList(cached.skills, job.skills)
  )
    return cached.text;
  const text = [
    job.title,
    job.company,
    ...(job.skills ?? []).map(techLabel),
    job.role ? roleLabel(job.role) : '',
    ...job.tags,
    job.location,
    job.locationLabel ?? '',
  ]
    .join(' ')
    .toLowerCase();
  if (haystacks.size >= 50_000) haystacks.clear();
  haystacks.set(job.slug, {
    title: job.title,
    company: job.company,
    location: job.location,
    locationLabel: job.locationLabel,
    role: job.role,
    tags: job.tags,
    skills: job.skills,
    text,
  });
  return text;
}

/** A free-text term compiled once per query: substring pre-check, then the boundary regex. */
export function compileTerm(term: string): (text: string) => boolean {
  const lower = term.trim().toLowerCase();
  const pattern = termPattern(lower);
  if (!pattern) return () => false;
  return (text) => text.includes(lower) && pattern.test(text);
}

/**
 * TECH_ALIASES entries (vocabulary.ts) that search must NOT expand to their whole skill, because
 * the alias is a part or a neighbour of the skill, not another name for it. Searching "tailwind"
 * should not return every HTML/CSS job, "rag" every LLM job, or "eks" every Kubernetes job.
 * "For you" scoring still uses these aliases; only the search box ignores them. Measured on the
 * Dec 15 2026 catalog: without this list "tailwind" went 0 -> 236, "rag" 2 -> 653, "eks" 0 -> 795.
 * Lower-case, single words only (search splits the query on spaces before matching).
 */
const SEARCH_TEXT_ONLY_ALIASES: ReadonlySet<string> = new Set([
  'abap',
  'aks',
  'asp.net',
  'eks',
  'gke',
  'nuxt',
  'nuxt.js',
  'opensearch',
  'pl/sql',
  'pyspark',
  'rag',
  's/4hana',
  's4hana',
  'sass',
  'scss',
  'sveltekit',
  'swiftui',
  't-sql',
  'tailwind',
  'tailwindcss',
  'tsql',
]);

/**
 * One search-box word, matched against a listing.
 *
 * Why: people type the names they use ("golang", "k8s", "postgres"), but listings are tagged with
 * our canonical skills (Go, Kubernetes, PostgreSQL). A plain text match on "golang" only found
 * listings that spell it that way: on Dec 15 2026 it found 17 jobs, while the Go skill had 271.
 *
 * How: a word still matches the listing's text exactly as before (`compileTerm`). If the word
 * also names a known technology (`resolveTech`, the same aliases "For you" scoring uses), a
 * listing whose detected skills include that technology matches too. So this only ever adds
 * results; words that aren't technologies behave exactly as they did. Every word must still
 * match, so "golang senior" narrows as before.
 *
 * Only aliases that mean the same technology expand. Aliases that name a part or a neighbour of
 * a skill are listed in SEARCH_TEXT_ONLY_ALIASES and keep the plain text match.
 */
export function compileSearchTerm(
  term: string,
): (job: Pick<JobSummary, 'skills'>, text: string) => boolean {
  const matchesText = compileTerm(term);
  const skill = SEARCH_TEXT_ONLY_ALIASES.has(term) ? undefined : resolveTech(term);
  if (!skill) return (_job, text) => matchesText(text);
  return (job, text) => matchesText(text) || Boolean(job.skills?.includes(skill));
}

/** Whether a job lists `code`, or (unless strict) is explicitly open worldwide. */
export function countryMatch(job: CatalogJob, code: string, strict = false): boolean {
  return Boolean(job.countries?.includes(code) || (!strict && job.worldwide));
}
/**
 * How a job relates to a region: it names that region (or one nested with it, e.g. "EU" for
 * Europe or "EMEA" for Europe), lists a country inside it, or is explicitly worldwide.
 */
export function regionMatch(
  job: CatalogJob,
  slug: string,
): 'named' | 'country' | 'worldwide' | undefined {
  if (job.regions?.some((region) => regionsRelated(region, slug))) return 'named';
  if (job.countries?.some((code) => inRegion(code, slug))) return 'country';
  return job.worldwide ? 'worldwide' : undefined;
}

/**
 * Parsed `posted_at` (epoch ms, or NaN when unparseable, exactly like `Date.parse`).
 *
 * Why this exists: /jobs runs the date filter, the "posted within" facet and the default sort over
 * every listing (~5.5k) on every request, and `Date.parse` was a measurable share of the Worker's
 * CPU time per request (Cloudflare Free allows 10 ms). Listing objects are created once per isolate
 * (see catalog.ts), so the parsed value is remembered per object.
 *
 * Safety: the cached value is reused only while the object's `posted_at` is the very same string,
 * so a record that is edited or rebuilt is re-parsed. Results are identical to calling
 * `Date.parse(job.posted_at)` directly. A WeakMap keeps no listing alive after its catalog is gone.
 */
const postedTimes = new WeakMap<object, { posted_at: string; time: number }>();
export function postedTime(job: Pick<JobSummary, 'posted_at'>): number {
  const cached = postedTimes.get(job);
  if (cached && cached.posted_at === job.posted_at) return cached.time;
  const time = Date.parse(job.posted_at);
  postedTimes.set(job, { posted_at: job.posted_at, time });
  return time;
}

export type FilterDimension =
  | 'query'
  | 'location'
  | 'experience'
  | 'employmentType'
  | 'source'
  | 'salary'
  | 'visa'
  | 'relocation'
  | 'days'
  | 'skill'
  | 'role'
  | 'country'
  | 'region'
  | 'timezone'
  | 'minPay';
export type JobPredicate = (job: CatalogJob) => boolean;

/** One predicate per active filter, with search terms and regexes compiled once. */
export function compileFilters(
  filters: JobFilters,
  now = Date.now(),
): Partial<Record<FilterDimension, JobPredicate>> {
  const terms = filters.query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map(compileSearchTerm);
  const location = filters.location.trim();
  const strict = Boolean(filters.strict);
  const days = Number(filters.days) * DAY;
  const result: Partial<Record<FilterDimension, JobPredicate>> = {};
  if (location) {
    const pattern = termPattern(location);
    result.location = (job) => Boolean(pattern?.test(job.location));
  }
  if (filters.experience) result.experience = (job) => job.experience === filters.experience;
  if (filters.employmentType)
    result.employmentType = (job) => job.employmentType === filters.employmentType;
  if (filters.source) result.source = (job) => job.source === filters.source;
  if (filters.salary) result.salary = (job) => Boolean(job.salary);
  if (filters.visa) result.visa = (job) => job.visa === 'offered';
  if (filters.relocation) result.relocation = (job) => job.relocation === true;
  if (filters.days)
    result.days = (job) => {
      const age = now - postedTime(job);
      return age >= 0 && age <= days;
    };
  if (filters.skill) result.skill = (job) => Boolean(job.skills?.includes(filters.skill!));
  if (filters.role) result.role = (job) => job.role === filters.role;
  if (filters.country) result.country = (job) => countryMatch(job, filters.country!, strict);
  if (filters.region)
    result.region = (job) => {
      const match = regionMatch(job, filters.region!);
      return Boolean(match && (!strict || match !== 'worldwide'));
    };
  if (filters.tz !== undefined) {
    const offset = filters.tz;
    const statedOnly = Boolean(filters.tzOnly);
    result.timezone = (job) => timezoneMatch(job, offset) ?? !statedOnly;
  }
  if (filters.minPay) {
    const min = Number(filters.minPay);
    result.minPay = (job) => meetsMinPay(job, min);
  }
  // Last: Object.values keeps insertion order, so cheap equality checks run first.
  if (terms.length)
    result.query = (job) => {
      const text = searchText(job);
      return terms.every((test) => test(job, text));
    };
  return result;
}

export function hasOutlierAnnualUsd(pay: SalaryDetails): boolean {
  return (
    pay.currency === 'USD' &&
    pay.period === 'YEAR' &&
    [pay.min, pay.max].some((value) => value !== undefined && (value < 10_000 || value > 1_000_000))
  );
}

/** Comparable annual USD amount (max, else min) for structured pay; undefined otherwise. */
export function annualUsd(job: CatalogJob): number | undefined {
  const pay = job.salaryDetails;
  if (!pay || pay.currency !== 'USD' || pay.period !== 'YEAR' || hasOutlierAnnualUsd(pay))
    return undefined;
  return pay.max ?? pay.min;
}
const collator = new Intl.Collator();
const UTC_DAY = (time: number) => Math.floor(time / DAY);

/**
 * Sort a filtered list.
 * - newest (default): by UTC posting day, then quality within the day, then exact time.
 * - company: company A–Z.
 * - salary: structured annual USD pay (highest first), then other structured pay, then salary
 *   text only, then undisclosed; each tier by newest. Currencies are never converted.
 */
export function sortJobs<T extends CatalogJob>(jobs: T[], sort: string): T[] {
  if (sort === 'company') return jobs.sort((a, b) => collator.compare(a.company, b.company));
  const keyed = jobs.map((job) => {
    const time = postedTime(job) || 0;
    const usd = annualUsd(job);
    const tier = usd !== undefined ? 0 : job.salaryDetails ? 1 : job.salary ? 2 : 3;
    return { job, time, day: UTC_DAY(time), quality: job.quality ?? 0, usd: usd ?? 0, tier };
  });
  keyed.sort(
    sort === 'salary'
      ? (a, b) => a.tier - b.tier || b.usd - a.usd || b.time - a.time
      : (a, b) => b.day - a.day || b.quality - a.quality || b.time - a.time,
  );
  return keyed.map(({ job }) => job);
}

export function filterJobs<T extends CatalogJob>(
  jobs: T[],
  filters: JobFilters,
  now = Date.now(),
): T[] {
  const predicates = Object.values(compileFilters(filters, now));
  return sortJobs(
    jobs.filter((job) => predicates.every((test) => test(job))),
    filters.sort,
  );
}
export function displayDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date not provided'
    : date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
}
export function csvCell(value: string): string {
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
