import rawJobs from '../lib/jobs.json';
import { canSyndicate } from './sources';
import { assignDuplicateGroups, markDuplicates } from './duplicates';
import { enrich, jobQuality } from './enrich';
import { visaFacts } from './visa';
import {
  DAY,
  MAX_JOB_AGE_DAYS,
  generateJobSlug,
  hasOutlierAnnualUsd,
  legacyJobSlug,
  parseOffsets,
  stableId,
  type Job,
} from './jobs';
import { closedFromListing, type ClosedJob, type ClosedReason } from './closed-jobs';

export { toSummary } from './jobs';

const string = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
/** Numeric UTC offsets for the time zone filter; omitted when the source states none. */
function timezoneFacts(values: string[]): Pick<Job, 'timezones'> {
  const timezones = parseOffsets(values);
  return timezones.length ? { timezones } : {};
}
const stringList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .flatMap((item) => {
      const label = plainText(string(item)).slice(0, 100);
      const key = label.toLowerCase();
      if (!label || seen.has(key)) return [];
      seen.add(key);
      return [label];
    })
    .slice(0, 40);
};
const positiveNumber = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
const knownDate = (value: unknown, now: number) => {
  const date = Date.parse(string(value));
  return Number.isFinite(date) && date <= now ? new Date(date).toISOString() : undefined;
};

/** Convert to text; React/Astro escape the result instead of injecting source HTML. */
export function plainText(value: string): string {
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    rsquo: '’',
    lsquo: '‘',
    ldquo: '“',
    rdquo: '”',
    bull: '•',
  };
  return value
    .replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/?(?:p|div|h[1-6]|ul|ol)\b[^>]*>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, key: string) => {
      if (key.startsWith('#')) {
        const code =
          key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      }
      return entities[key.toLowerCase()] ?? entity;
    })
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n/g, '\n\n')
    .trim();
}
/**
 * A pay label that repeats one amount as a range, shown once:
 * "USD 5 – 5 / hour" → "USD 5 / hour", "40 – 40 (currency not provided) / hour" → "40 (currency …".
 *
 * Why here: the scraper wrote these labels when a source sent the same minimum and maximum
 * (agent/normalize.py salary_details, fixed in the same change). A stored listing keeps its old
 * label until its feed sends it again, which for most never happens before it ages out (up to 30
 * days), so the snapshot is also tidied when the site reads it. The label is printed as is on the
 * job page.
 *
 * Only an exact repeat right at the start of a scraper-written label is collapsed (optional
 * currency code, amount, " – ", the same amount). Real ranges ("USD 5 – 50"), free text from a
 * source and structured pay (salary_min / salary_max) are left untouched.
 */
export function singleAmountLabel(label: string): string {
  return label.replace(/^((?:[A-Z]{3} )?)([\d,.]+) – \2(?= |$)/, '$1$2');
}
export function safeUrl(value: unknown): string {
  try {
    const url = new URL(string(value));
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : '';
  } catch {
    return '';
  }
}
export function normalizeJobs(input: unknown, now = Date.now()): Job[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const jobs = input
    .flatMap((value): Job[] => {
      const raw = record(value);
      const url = safeUrl(raw.url),
        title = plainText(string(raw.title)),
        company = plainText(string(raw.company));
      if (!url || !title || !company || seen.has(url)) return [];
      seen.add(url);
      const publication = knownDate(raw.posted_at, now);
      const update = knownDate(raw.updated_at, now);
      const timestamp = Date.parse(publication || update || '');
      const posted_at =
        Number.isFinite(timestamp) && timestamp <= now ? new Date(timestamp).toISOString() : '';
      const expires = Date.parse(string(raw.valid_through));
      const description = plainText(string(raw.description));
      const text = `${title} ${description}`;
      const id = /^[a-zA-Z0-9_-]{1,80}$/.test(string(raw.id)) ? string(raw.id) : stableId(url);
      const location = plainText(string(raw.location)) || 'Remote · check location requirements';
      const applicantCountries = Array.isArray(raw.applicant_countries)
        ? raw.applicant_countries.filter(
            (c): c is string => typeof c === 'string' && /^[A-Z]{2}$/.test(c),
          )
        : [];
      const categories = stringList(raw.categories);
      const facts = enrich({
        title,
        company,
        description,
        location,
        sourceTags: stringList(raw.tags),
        categories,
        sourceLevel: string(raw.experience_level),
        applicantCountries,
        locationComplete: raw.location_complete === true,
      });
      const experience = facts.experience;
      const sourceEmploymentType = [
        'FULL_TIME',
        'PART_TIME',
        'CONTRACTOR',
        'INTERN',
        'TEMPORARY',
        'VOLUNTEER',
        'OTHER',
      ].includes(string(raw.employment_type))
        ? string(raw.employment_type)
        : '';
      const employmentType = [
        'FULL_TIME',
        'PART_TIME',
        'CONTRACTOR',
        'INTERN',
        'TEMPORARY',
        'VOLUNTEER',
        'OTHER',
      ].includes(string(raw.employment_type))
        ? string(raw.employment_type)
        : /\bpart.time\b/i.test(text)
          ? 'PART_TIME'
          : /\b(contractor|freelance)\b/i.test(title)
            ? 'CONTRACTOR'
            : /\bfull.time\b/i.test(text)
              ? 'FULL_TIME'
              : experience === 'intern'
                ? 'INTERN'
                : '';
      const min = positiveNumber(raw.salary_min),
        max = positiveNumber(raw.salary_max);
      const currency = /^[A-Z]{3}$/.test(string(raw.salary_currency))
        ? string(raw.salary_currency)
        : '';
      const period = ['HOUR', 'DAY', 'WEEK', 'FORTNIGHT', 'MONTH', 'YEAR'].includes(
        string(raw.salary_period),
      )
        ? string(raw.salary_period)
        : '';
      const salaryDetails =
        (min || max) && (!min || !max || min <= max) && currency && period
          ? { min, max, currency, period }
          : undefined;
      const job: Job = {
        id,
        slug: generateJobSlug({ id, title, company }),
        title,
        company,
        url,
        source: string(raw.source) || 'External job board',
        posted_at,
        ...(!publication && update ? { dateKind: 'updated' as const } : {}),
        salary:
          salaryDetails && hasOutlierAnnualUsd(salaryDetails)
            ? ''
            : singleAmountLabel(plainText(string(raw.salary))),
        location,
        description,
        excerpt: (plainText(string(raw.source_excerpt)) || description)
          .replace(/\s+/g, ' ')
          .slice(0, 180),
        employmentType,
        sourceEmploymentType,
        experienceLevel: plainText(string(raw.experience_level)),
        applyUrl: safeUrl(raw.apply_url) || url,
        companyLogo: safeUrl(raw.company_logo),
        companyUrl: safeUrl(raw.company_url),
        lastSeenAt: knownDate(raw.last_seen_at, now),
        // Seen in a feed or verified open at the source (agent/lifecycle.py); older snapshots
        // only know when the listing was last seen.
        lastConfirmedOpen:
          knownDate(raw.last_confirmed_open, now) ?? knownDate(raw.last_seen_at, now),
        firstSeenAt: knownDate(raw.first_seen_at, now),
        timezoneRestrictions: stringList(raw.timezone_restrictions),
        ...timezoneFacts(stringList(raw.timezone_restrictions)),
        // Visa sponsorship and relocation help, only where the listing's own words say so.
        ...visaFacts(`${title}.\n${description}`),
        categories,
        allowSyndication: canSyndicate({
          source: string(raw.source),
          allowSyndication: raw.allow_syndication !== false,
        }),
        salaryDetails,
        applicantCountries,
        archived:
          !posted_at ||
          now - timestamp > MAX_JOB_AGE_DAYS * DAY ||
          (Number.isFinite(expires) && expires <= now),
        ...(Number.isFinite(expires) ? { validThrough: new Date(expires).toISOString() } : {}),
        ...facts,
      };
      job.quality = jobQuality(job);
      return [job];
    })
    .sort((a, b) => (Date.parse(b.posted_at) || 0) - (Date.parse(a.posted_at) || 0));
  assignDuplicateGroups(jobs);
  return jobs;
}
const database = normalizeJobs(rawJobs);
const isClosed = (job: Job, now: number) =>
  job.archived ||
  now - Date.parse(job.posted_at) > MAX_JOB_AGE_DAYS * DAY ||
  Boolean(job.validThrough && Date.parse(job.validThrough) <= now);
/**
 * Every open listing, including cross-source duplicates. Listings that aged out or expired since
 * the last scrape are closed (see `getClosedSnapshotJobs`), exactly like the ones the scraper
 * removed: they are not listed, indexed or served as full pages.
 */
export function getAllJobs(): Job[] {
  const now = Date.now();
  // markDuplicates marks in place: hand it fresh copies.
  return markDuplicates(database.filter((job) => !isClosed(job, now)).map((job) => ({ ...job })));
}
/** Live listings; cross-source duplicates are folded into their primary unless requested. */
export function getActiveJobs(options: { includeDuplicates?: boolean } = {}): Job[] {
  return getAllJobs().filter(
    (job) => !job.archived && (options.includeDuplicates || !job.duplicateOf),
  );
}
/** Same resolution order as catalog.ts#findJob. */
export function findJob(slug: string): Job | undefined {
  const all = getAllJobs();
  return (
    all.find((job) => job.slug === slug || job.id === slug) ??
    all.find((job) => legacyJobSlug(job) === slug) ??
    all.find((job) => slug.endsWith(`-${job.id}`))
  );
}
/** Snapshot listings that aged out or expired since the last scrape, as tombstones. */
export function getClosedSnapshotJobs(now = Date.now()): ClosedJob[] {
  return database
    .filter((job) => isClosed(job, now))
    .flatMap((job) => {
      const closed = closedFromListing(job, now);
      return closed ? [closed] : [];
    });
}

const REASONS: ClosedReason[] = ['aged', 'expired', 'removed'];
/**
 * Tombstones written by the scraper (`src/lib/closed-jobs.json`), normalised with the same rules
 * as open listings so the slug, role and skills match what the open listing had. Tombstones carry
 * no description, so skills come from the title, tags and categories only.
 */
export function normalizeClosedJobs(input: unknown, now = Date.now()): ClosedJob[] {
  const payload = record(input);
  if (!Array.isArray(payload.jobs)) return [];
  return payload.jobs.flatMap((value): ClosedJob[] => {
    const raw = record(value);
    const reason = string(raw.reason) as ClosedReason;
    const closedAt = Date.parse(string(raw.closed_at));
    const expiresAt = Date.parse(string(raw.expires_at));
    if (!REASONS.includes(reason) || !Number.isFinite(closedAt) || !Number.isFinite(expiresAt))
      return [];
    // Normalise as an open record would have been (dates are judged at closing time).
    const [job] = normalizeJobs([{ ...raw, description: '' }], Math.max(closedAt, now));
    if (!job) return [];
    const confirmed = knownDate(raw.last_confirmed_open, Math.max(closedAt, now));
    return [
      {
        id: job.id,
        slug: job.slug,
        title: job.title,
        company: job.company,
        source: job.source,
        posted_at: job.posted_at,
        ...(job.dateKind ? { dateKind: job.dateKind } : {}),
        closedAt: new Date(closedAt).toISOString(),
        reason,
        ...(string(raw.evidence) ? { evidence: string(raw.evidence) } : {}),
        expiresAt: new Date(expiresAt).toISOString(),
        ...(confirmed ? { lastConfirmedOpen: confirmed } : {}),
        ...(job.location ? { location: job.location } : {}),
        ...(job.role ? { role: job.role } : {}),
        ...(job.skills?.length ? { skills: job.skills } : {}),
        tags: job.tags.slice(0, 12),
        ...(job.experience ? { experience: job.experience } : {}),
        ...(job.employmentType ? { employmentType: job.employmentType } : {}),
      },
    ];
  });
}
