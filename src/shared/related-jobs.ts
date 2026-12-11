import { matchesTerm, SKILLS, type CatalogJob, type JobSummary } from './jobs';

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

/**
 * Rank a small on-site shortlist; this is relevance, not applicant eligibility.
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
        !(self.dupGroup && other.dupGroup === self.dupGroup)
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
