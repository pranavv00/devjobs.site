/**
 * Curation helpers: homepage selection and the company registry. Pure; callers pass the active,
 * primary-only listings (catalog.ts wraps these with the live catalog).
 */
import { bestCompanyName, companyKey } from './companies';
import type { CatalogJob } from './jobs';
import { isEngineeringRole } from './vocabulary';

const DAY = 86_400_000;

/**
 * Homepage selection: recent (≤ 7 days, widening to 30 if needed), developer roles, English,
 * ordered by posting day then quality (which prefers salary, logo and known eligibility), at most
 * one listing per company (two if the pool is thin), and no source holding more than half.
 */
export function selectFeatured<T extends CatalogJob>(jobs: T[], n = 12, now = Date.now()): T[] {
  const eligible = (maxAge: number) =>
    jobs
      .map((job) => ({ job, time: Date.parse(job.posted_at) }))
      .filter(
        ({ job, time }) =>
          !job.archived &&
          !job.duplicateOf &&
          !job.lang &&
          isEngineeringRole(job.role) &&
          now - time >= 0 &&
          now - time <= maxAge,
      )
      .sort(
        (a, b) =>
          Math.floor(b.time / DAY) - Math.floor(a.time / DAY) ||
          (b.job.quality ?? 0) - (a.job.quality ?? 0) ||
          b.time - a.time ||
          (a.job.slug < b.job.slug ? -1 : 1),
      )
      .map(({ job }) => job);
  let pool = eligible(7 * DAY);
  if (pool.length < n * 3) pool = eligible(30 * DAY);
  const picked: T[] = [];
  const perCompany = new Map<string, number>();
  const perSource = new Map<string, number>();
  const sourceCap = Math.ceil(n / 2);
  for (const companyCap of [1, 2])
    for (const sourceLimit of [sourceCap, n])
      for (const job of pool) {
        if (picked.length >= n) return picked;
        if (picked.includes(job)) continue;
        const company = job.companySlug ?? companyKey(job.company);
        if ((perCompany.get(company) ?? 0) >= companyCap) continue;
        if ((perSource.get(job.source) ?? 0) >= sourceLimit) continue;
        picked.push(job);
        perCompany.set(company, (perCompany.get(company) ?? 0) + 1);
        perSource.set(job.source, (perSource.get(job.source) ?? 0) + 1);
      }
  return picked;
}

export interface CompanyProfile {
  /** Stable, unique URL slug (canonical company key). */
  slug: string;
  /** Preferred display spelling across listings. */
  name: string;
  /** Every spelling seen ("Bjak", "BJAK"). */
  aliases: string[];
  logo?: string;
  /** Active primary listings. */
  jobs: number;
  skills: { key: string; count: number }[];
  roles: { key: string; count: number }[];
  /** Strict country counts. */
  countries: { key: string; count: number }[];
  worldwide: number;
  sources: string[];
  newestPostedAt: string | null;
}

function top(counts: Map<string, number>, limit: number) {
  return [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
    .slice(0, limit);
}

/** Canonical company registry, most active first, then by slug. */
export function buildCompanies(jobs: CatalogJob[]): CompanyProfile[] {
  const groups = new Map<string, CatalogJob[]>();
  for (const job of jobs) {
    const key = job.companySlug ?? companyKey(job.company);
    const list = groups.get(key);
    if (list) list.push(job);
    else groups.set(key, [job]);
  }
  const profiles: CompanyProfile[] = [];
  for (const [slug, list] of groups) {
    const skills = new Map<string, number>(),
      roles = new Map<string, number>(),
      countries = new Map<string, number>(),
      logos = new Map<string, number>();
    let worldwide = 0,
      newest = -Infinity;
    for (const job of list) {
      for (const skill of job.skills ?? []) skills.set(skill, (skills.get(skill) ?? 0) + 1);
      if (job.role) roles.set(job.role, (roles.get(job.role) ?? 0) + 1);
      for (const code of job.countries ?? []) countries.set(code, (countries.get(code) ?? 0) + 1);
      if (job.worldwide) worldwide++;
      if (job.companyLogo) logos.set(job.companyLogo, (logos.get(job.companyLogo) ?? 0) + 1);
      const time = Date.parse(job.posted_at);
      if (time > newest) newest = time;
    }
    const logo = top(logos, 1)[0]?.key;
    profiles.push({
      slug,
      name: bestCompanyName(list.map((job) => job.company)),
      aliases: [...new Set(list.map((job) => job.company))].sort(),
      ...(logo ? { logo } : {}),
      jobs: list.length,
      skills: top(skills, 8),
      roles: top(roles, 5),
      countries: top(countries, 8),
      worldwide,
      sources: [...new Set(list.map((job) => job.source))].sort(),
      newestPostedAt: Number.isFinite(newest) ? new Date(newest).toISOString() : null,
    });
  }
  return profiles.sort((a, b) => b.jobs - a.jobs || (a.slug < b.slug ? -1 : 1));
}
