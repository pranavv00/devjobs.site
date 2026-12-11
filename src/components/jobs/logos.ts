/**
 * Server-only. Some sources omit the employer logo on a listing even though another listing for
 * the same company (same canonical company key) carries one. Rows borrow that logo so the same
 * employer looks the same everywhere. Only the logo is borrowed; no other fact is.
 */
import { companyKey } from '@/shared/companies';
import { getCompanies } from '@/shared/catalog';
import type { CatalogJob, JobSummary } from '@/shared/jobs';

let cache: { companies: ReturnType<typeof getCompanies>; logos: Map<string, string> } | undefined;
function logoIndex(): Map<string, string> {
  const companies = getCompanies();
  if (cache?.companies !== companies) {
    const logos = new Map<string, string>();
    for (const company of companies) if (company.logo) logos.set(company.slug, company.logo);
    cache = { companies, logos };
  }
  return cache.logos;
}

/** The logo we hold for this company, from any of its live listings. */
export function companyLogo(job: Pick<CatalogJob, 'company' | 'companySlug' | 'companyLogo'>) {
  return job.companyLogo ?? logoIndex().get(job.companySlug ?? companyKey(job.company));
}

export function withCompanyLogos<T extends JobSummary>(jobs: T[]): T[] {
  return jobs.map((job) => {
    if (job.companyLogo) return job;
    const logo = companyLogo(job);
    return logo ? { ...job, companyLogo: logo } : job;
  });
}
