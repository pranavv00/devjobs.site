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
import type { JobFacts, JobSummary } from './jobs';
import { isEngineeringRole } from './vocabulary';

export type IndexabilityInput = Pick<JobSummary, 'archived' | 'role'> &
  Pick<JobFacts, 'duplicateOf'>;

export function isIndexableJob(job: IndexabilityInput): boolean {
  return !job.archived && !job.duplicateOf && isEngineeringRole(job.role);
}
