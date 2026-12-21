/**
 * Presentation helpers for job data. They only reshape what the source supplied for display;
 * they never infer facts the listing does not contain. Full original strings stay available
 * (title attributes, the job detail page) wherever a value is shortened.
 */
import type { Job, JobSummary } from '@/shared/jobs';
import { JOB_SOURCES } from '@/shared/sources';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Request-time clock for server rendering; a function so render code stays declarative. */
export function currentTime(): number {
  return Date.now();
}

export function isValidDate(value: string | undefined): value is string {
  return Boolean(value) && !Number.isNaN(Date.parse(value!));
}

/** "Dec 9, 2026" in UTC, so server and browser agree. */
export function absoluteDate(value: string): string {
  if (!isValidDate(value)) return 'Date not provided';
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Compact age: "5h ago", "3d ago", "2mo ago". Future dates (clock skew) read as "just now". */
export function relativeAge(value: string, now: number): string {
  if (!isValidDate(value)) return '';
  const age = now - Date.parse(value);
  if (age < HOUR) return 'just now';
  if (age < DAY) return `${Math.floor(age / HOUR)}h ago`;
  const days = Math.floor(age / DAY);
  if (days < 60) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

/** Long form for screen readers and titles: "3 days ago". */
export function relativeAgeLong(value: string, now: number): string {
  if (!isValidDate(value)) return '';
  const age = now - Date.parse(value);
  if (age < HOUR) return 'less than an hour ago';
  if (age < DAY) {
    const hours = Math.floor(age / HOUR);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }
  const days = Math.floor(age / DAY);
  if (days < 60) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  const months = Math.floor(days / 30);
  return `${months} months ago`;
}

/** How many days apart the source's date and our first sighting must be before we mention it. */
export const REDATED_AFTER_DAYS = 7;
/**
 * When DevJobs first saw a listing, returned only when that was at least a day before the
 * source's own date (a later first sighting just means we found it late, which says nothing
 * about the role). `redated` marks a source date at least
 * `REDATED_AFTER_DAYS` newer than the first sighting: the source re-dated (bumped or reposted) a
 * role it was already listing, so the role has been open longer than its date suggests, one of
 * the common signs of a "ghost" job. Both dates are facts we recorded; nothing is guessed.
 */
export function listingHistory(
  job: Pick<Job, 'posted_at' | 'firstSeenAt'>,
): { firstSeen: string; redated: boolean } | undefined {
  const { firstSeenAt, posted_at } = job;
  if (!isValidDate(firstSeenAt) || !isValidDate(posted_at)) return undefined;
  const gap = (Date.parse(posted_at) - Date.parse(firstSeenAt)) / DAY;
  if (gap < 1) return undefined;
  return { firstSeen: firstSeenAt, redated: gap >= REDATED_AFTER_DAYS };
}

export function dateLabel(job: Pick<JobSummary, 'dateKind'>): 'Posted' | 'Updated' {
  return job.dateKind === 'updated' ? 'Updated' : 'Posted';
}

const PERIODS: Record<string, string> = {
  year: '/yr',
  month: '/mo',
  week: '/wk',
  day: '/day',
  hour: '/hr',
};
const SALARY =
  /^(?:([A-Z]{3}) )?([\d,.]+)(?: – ([\d,.]+))?( \(currency not provided\))?(?: \/ (\w+)| \(pay period not provided\))?$/;

function compactNumber(raw: string): string {
  const value = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(value)) return raw;
  if (value < 1000) return String(Math.round(value * 100) / 100);
  const thousands = Math.round(value / 100) / 10;
  return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(1)}k`;
}

export interface SalaryParts {
  currency: string;
  amount: string;
  period: string;
}

/**
 * "USD 121,186.33 – 152,969.12 / year" → { currency: 'USD', amount: '121.2k–153k', period: '/yr' }.
 * Unrecognised formats return the original string as the amount.
 */
export function salaryParts(salary: string): SalaryParts | null {
  const text = salary.trim();
  if (!text) return null;
  const match = SALARY.exec(text);
  if (!match) return { currency: '', amount: text, period: '' };
  const [, currency = '', min, max, , period] = match;
  const low = compactNumber(min);
  const high = max ? compactNumber(max) : '';
  return {
    currency,
    amount: high && high !== low ? `${low}–${high}` : low,
    period: period ? (PERIODS[period] ?? `/${period}`) : '',
  };
}

export function compactSalary(salary: string): string {
  const parts = salaryParts(salary);
  if (!parts) return '';
  return [parts.currency, `${parts.amount}${parts.period ? ` ${parts.period}` : ''}`]
    .filter(Boolean)
    .join(' ');
}

/** Listing locations can name dozens of countries; rows show the first two and a count. */
export function locationLabel(location: string): string {
  const text = location.trim();
  if (!text) return 'Location not stated';
  const parts = text
    .split(/\s*[,;]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length <= 3) return text;
  return `${parts.slice(0, 2).join(', ')} +${parts.length - 2} more`;
}

export function locationCount(location: string): number {
  return location
    .split(/\s*[,;]\s*/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

const GENERIC_TAGS = new Set(['remote', 'remote job', 'digital nomad', 'anywhere', 'worldwide']);

/** Up to `limit` distinct, non-generic tags plus how many were left out. */
export function visibleTags(tags: string[], limit = 3): { shown: string[]; hidden: number } {
  const seen = new Set<string>();
  const useful = tags.filter((tag) => {
    const key = tag.trim().toLowerCase();
    if (!key || GENERIC_TAGS.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { shown: useful.slice(0, limit), hidden: Math.max(0, useful.length - limit) };
}

const EMPLOYMENT: Record<string, string> = {
  FULL_TIME: 'Full time',
  PART_TIME: 'Part time',
  CONTRACTOR: 'Contract',
  INTERN: 'Internship',
  TEMPORARY: 'Temporary',
  VOLUNTEER: 'Volunteer',
  OTHER: 'Other',
};
export function employmentLabel(value: string | undefined): string {
  if (!value) return '';
  return EMPLOYMENT[value] ?? value.toLowerCase().replaceAll('_', ' ');
}

const EXPERIENCE: Record<string, string> = {
  intern: 'Internship',
  junior: 'Junior / entry',
  mid: 'Mid level',
  senior: 'Senior',
  lead: 'Lead / staff',
};
export function experienceLabel(value: string | undefined): string {
  if (!value) return '';
  return EXPERIENCE[value] ?? value;
}

/** Two-letter monogram from the company name, skipping punctuation. */
export function monogram(company: string): string {
  const words = company
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** Display name of a source board ("WeWorkRemotely" → "We Work Remotely"). */
export function sourceLabel(name: string): string {
  return JOB_SOURCES.find((source) => source.name === name)?.label ?? name;
}

export function sourceUrl(name: string): string | undefined {
  return JOB_SOURCES.find((source) => source.name === name)?.url;
}

/** "-3.5" → "UTC−3:30", "0" → "UTC", "14" → "UTC+14". Unparseable values are returned as given. */
export function utcOffset(value: string): string {
  const hours = Number(value);
  if (!Number.isFinite(hours) || Math.abs(hours) > 14) return value;
  if (hours === 0) return 'UTC';
  const whole = Math.trunc(Math.abs(hours));
  const minutes = Math.round((Math.abs(hours) - whole) * 60);
  return `UTC${hours < 0 ? '−' : '+'}${whole}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`;
}

/**
 * Source time-zone offsets as readable spans: ["-8", "-7", "-6", "-5"] → ["UTC−8 to UTC−5"].
 * Offsets no more than an hour apart join one span; nothing is added that the source omitted.
 */
export function timezoneSpans(offsets: string[]): string[] {
  const numbers = [...new Set(offsets.map(Number))]
    .filter((value) => Number.isFinite(value) && Math.abs(value) <= 14)
    .sort((a, b) => a - b);
  const odd = offsets.filter((value) => !Number.isFinite(Number(value)));
  const spans: [number, number][] = [];
  for (const value of numbers) {
    const last = spans.at(-1);
    if (last && value - last[1] <= 1) last[1] = value;
    else spans.push([value, value]);
  }
  return [
    ...spans.map(([low, high]) =>
      low === high
        ? utcOffset(String(low))
        : `${utcOffset(String(low))} to ${utcOffset(String(high))}`,
    ),
    ...odd,
  ];
}

/** "A", "A and B", "A, B and C"; past `max` items: "A, B and 12 more". */
export function listSummary(items: string[], max = 2): string {
  if (items.length <= max + 1) {
    return items.length <= 1
      ? (items[0] ?? '')
      : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  }
  return `${items.slice(0, max).join(', ')} and ${formatCount(items.length - max)} more`;
}
