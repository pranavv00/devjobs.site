/**
 * Number and date formatting for landing-page copy. Pure; every output is a rendering of a real
 * figure (nothing is rounded up or estimated beyond the stated precision).
 */
export const count = (value: number) => value.toLocaleString('en-US');

/** "$135,000". */
export const usd = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;

/** "$135k", "$132.5k" (one decimal only when it is not a whole thousand). */
export function usdK(value: number): string {
  const thousands = Math.round(value / 100) / 10;
  return `$${Number.isInteger(thousands) ? thousands : thousands.toFixed(1)}k`;
}

/** Whole-number percentage of a share (0–1): "41%". */
export const percent = (share: number) => `${Math.round(share * 100)}%`;
export const shareOf = (part: number, whole: number) => (whole ? part / whole : 0);

const parts = (iso: string) => new Date(iso);
/** "11 December 2026" (UTC). */
export function longDate(iso: string): string {
  return parts(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
/** "11 Dec 2026" (UTC). */
export function shortDate(iso: string): string {
  return parts(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
/** "Dec 2026" (UTC). */
export function monthYear(iso: string): string {
  return parts(iso).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
/** "11 Dec 2026, 22:19 UTC". */
export function dateTimeUtc(iso: string): string {
  const date = parts(iso);
  const time = date.toISOString().slice(11, 16);
  return `${shortDate(iso)}, ${time} UTC`;
}

/** "1 role" / "12 roles". */
export const plural = (value: number, one: string, many = `${one}s`) =>
  `${count(value)} ${value === 1 ? one : many}`;

/** Upper-cases the first letter only. */
export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "A, B and C". */
export function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

const SMALL_WORDS = new Set(['a', 'and', 'in', 'of', 'on', 'or', 'the', 'for', 'to', '&', '/']);
/** Brand names written in lower case stay lower case in titles. */
const LOWERCASE_BRANDS = new Set(['dbt']);
/** Headline case: capitalise words except short function words and lower-case brands. */
export function titleCase(text: string): string {
  return text
    .split(' ')
    .map((word, index) => {
      if (index > 0 && SMALL_WORDS.has(word)) return word;
      if (LOWERCASE_BRANDS.has(word)) return word;
      // Mixed-case names (iOS, macOS) keep their spelling.
      if (/[A-Z]/.test(word)) return word;
      return word.replace(/^[a-z]/, (char) => char.toUpperCase());
    })
    .join(' ');
}

/** The first candidate no longer than `max`, else the shortest. */
export function fitFirst(candidates: string[], max: number): string {
  return (
    candidates.find((candidate) => candidate.length <= max) ??
    [...candidates].sort((a, b) => a.length - b.length)[0]
  );
}
