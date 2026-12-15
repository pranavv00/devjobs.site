/**
 * The single rule for "may search engines index this job page?".
 *
 * Shared by the job page (robots meta, canonical, JobPosting markup), the sitemap, the landing-page
 * registry and the SEO audit, so those can never disagree about a listing.
 *
 * A listing is indexable when it is still open, is the primary copy of the posting (not a duplicate
 * found on a second job board) and is an engineering role. Everything else stays reachable for
 * people but carries `noindex` and stays out of sitemaps, landing pages and structured data.
 */
import type { Job, JobFacts, JobSummary } from './jobs';
import { canSyndicate } from './sources';
import { isEngineeringRole } from './vocabulary';

export type IndexabilityInput = Pick<JobSummary, 'archived' | 'role'> &
  Pick<JobFacts, 'duplicateOf'>;

export function isIndexableJob(job: IndexabilityInput): boolean {
  return !job.archived && !job.duplicateOf && isEngineeringRole(job.role);
}

export type JobPageIndexabilityInput = IndexabilityInput &
  Pick<JobSummary, 'source'> &
  Partial<Pick<Job, 'allowSyndication'>>;

/**
 * May search engines index the job's own page (`/jobs/<slug>`)? isIndexableJob, plus a source that
 * allows its listings to be republished (sources.ts#canSyndicate). Himalayas and Remotive do not,
 * so their pages stay up for people but carry `noindex` and stay out of the job sitemap, the same
 * way they already stay out of JobPosting markup, RSS feeds and the jobs API. Otherwise thousands
 * of pages would ask Google to index text copied from another job board.
 *
 * Landing pages (hub-registry.ts) still count and link these listings through isIndexableJob: a
 * landing page shows only the title, company and facts, not the copied description. Used by the
 * job page's robots meta, the job sitemap and the SEO audit, so those agree with each other.
 */
export function isIndexableJobPage(job: JobPageIndexabilityInput): boolean {
  return isIndexableJob(job) && canSyndicate(job);
}
