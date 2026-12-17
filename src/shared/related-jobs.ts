import { matchesTerm, regionMatch, SKILLS, type CatalogJob, type JobSummary } from './jobs';
import { SOURCE_LIST_CAP } from './locations';
import { inRegion } from './regions';

// Legacy fallbacks for records without taxonomy fields (hand-built summaries, older snapshots).
const ROLE_TERMS = [
  'frontend',
  'backend',
  'full stack',
  'full-stack',
  'mobile',
  'devops',
  'data analyst',
  'data scientist',
  'machine learning',
  'security',
  'designer',
];
const LEGACY_SLUGS: Record<string, string> = {
  'Node.js': 'nodejs',
  'C++': 'cpp',
  'C#': 'csharp',
  '.NET': 'dotnet',
  'Machine learning': 'machine-learning',
};
function skillsOf(job: CatalogJob): string[] {
  if (job.skills?.length) return job.skills;
  const text = `${job.title} ${job.tags.join(' ')}`;
  return SKILLS.filter((skill) => matchesTerm(text, skill)).map(
    (skill) => LEGACY_SLUGS[skill] ?? skill.toLowerCase(),
  );
}
function legacyRoles(job: CatalogJob): string[] {
  return ROLE_TERMS.filter((term) => matchesTerm(job.title, term));
}
const companyOf = (job: CatalogJob) => job.companySlug ?? job.company.toLowerCase();

/** Whether a listing says where it hires in a way worth judging by. */
function placed(job: CatalogJob): boolean {
  if (job.worldwide) return false;
  // A list as long as the old scraper cap may have been cut short (alphabetically, so the US is
  // usually missing): judge nothing rather than hide roles its readers can apply to.
  if ((job.countries?.length ?? 0) >= SOURCE_LIST_CAP) return false;
  return Boolean(job.countries?.length || job.regions?.length);
}

/**
 * Whether someone who can apply to `self` can likely apply to `other` too, judged from where each
 * listing says it hires. A job page should not suggest a US-only role to someone reading a
 * Philippines-only one. Lenient where the data is thin: when either side is open worldwide,
 * names no place, or has a possibly truncated list, the role stays.
 * Countries match on any shared country. Regions match only when one is inside the other
 * (EU inside Europe): partly overlapping regions like Europe and Asia share too little.
 */
function openToSameApplicants(self: CatalogJob, other: CatalogJob): boolean {
  if (!placed(self) || !placed(other)) return true;
  const countries = self.countries ?? [];
  return (
    // A country `self` hires in, listed by `other` directly or through a region containing it.
    countries.some(
      (code) =>
        other.countries?.includes(code) || other.regions?.some((slug) => inRegion(code, slug)),
    ) ||
    // A region `self` hires in that `other` names (or nests with) or has a country inside.
    (self.regions ?? []).some((slug) => regionMatch(other, slug))
  );
}

/**
 * Rank a small on-site shortlist of roles open to the same applicants (`openToSameApplicants`):
 * fewer than three suggestions beats one the reader can't apply to.
 * Score: same taxonomy role 3 (1 for the generic software-engineer; legacy title role words 2
 * each), +1 per shared skill (up to 4),
 * +1 for the same employer. Needs a role or skill overlap; employer alone is not enough.
 * Equal scores fall back to recency. Duplicates of one opening and repeated employer/title pairs
 * appear once.
 */
export function relatedJobs(job: JobSummary, candidates: JobSummary[]): JobSummary[] {
  const self = job as CatalogJob;
  const skills = new Set(skillsOf(self));
  const roles = self.role ? [] : legacyRoles(self);
  const seen = new Set([`${companyOf(self)}|${job.title.toLowerCase()}`]);
  return candidates
    .filter((candidate) => {
      const other = candidate as CatalogJob;
      return (
        !other.archived &&
        other.id !== job.id &&
        !other.duplicateOf &&
        !(self.dupGroup && other.dupGroup === self.dupGroup) &&
        openToSameApplicants(self, other)
      );
    })
    .map((candidate) => {
      const other = candidate as CatalogJob;
      const sharedSkills = Math.min(4, skillsOf(other).filter((skill) => skills.has(skill)).length);
      const roleScore = self.role
        ? self.role === other.role
          ? self.role === 'software-engineer'
            ? 1
            : 3
          : 0
        : roles.filter((role) => matchesTerm(other.title, role)).length * 2;
      const relevance = sharedSkills + roleScore;
      const score = relevance ? relevance + (companyOf(other) === companyOf(self) ? 1 : 0) : 0;
      return { candidate, score, time: Date.parse(candidate.posted_at) || 0 };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.time - a.time)
    .filter(({ candidate }) => {
      const key = `${companyOf(candidate)}|${candidate.title.toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3)
    .map(({ candidate }) => candidate);
}
