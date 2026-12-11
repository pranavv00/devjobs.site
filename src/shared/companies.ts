/**
 * Canonical company identity. Pure and browser-safe.
 *
 * Identity is case-, accent-, punctuation- and whitespace-insensitive, and ignores a trailing
 * legal-form suffix ("Inc.", "GmbH", "Ltd"). "Bjak" and "BJAK" are one employer; "Acme" and
 * "Acme Labs" are not. The key doubles as the URL slug, so it is stable across builds.
 */
import { stableId } from './jobs';

const LEGAL_SUFFIX =
  /(?:\s+(?:inc|incorporated|llc|l l c|ltd|limited|gmbh|ag|corp|corporation|co|company|plc|bv|b v|nv|sa|s a|sas|sarl|srl|spa|s p a|ltda|oy|ab|pty|pte|kg|se|sl|s l|lp|llp))+$/;

/** Canonical slug for a company name: "BJAK" → "bjak", "Example & Co., Inc." → "example". */
export function companyKey(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const stripped =
    base
      .replace(LEGAL_SUFFIX, '')
      .replace(/\s+and$/, '')
      .trim() || base;
  const slug = stripped.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  // Non-Latin names ("株式会社…") keep a stable hashed slug instead of an empty one.
  return slug || `company-${stableId(stripped || name)}`;
}

/**
 * Preferred display spelling among variants: most frequent, then mixed case over ALL CAPS or
 * all lowercase, then shortest, then alphabetical (deterministic).
 */
export function bestCompanyName(variants: string[]): string {
  const counts = new Map<string, number>();
  for (const name of variants) counts.set(name, (counts.get(name) ?? 0) + 1);
  const mixed = (name: string) =>
    name !== name.toUpperCase() && name !== name.toLowerCase() ? 1 : 0;
  return (
    [...counts].sort(
      ([a, ca], [b, cb]) =>
        cb - ca || mixed(b) - mixed(a) || a.length - b.length || a.localeCompare(b),
    )[0]?.[0] ?? ''
  );
}
