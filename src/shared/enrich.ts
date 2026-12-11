/**
 * Per-listing enrichment applied during normalisation (build time): skills, role, display tags,
 * eligibility, location label, seniority, language, company key and quality.
 */
import { companyKey } from './companies';
import type { Job } from './jobs';
import { locationLabel, resolveEligibility } from './locations';
import { detectLanguage, detectSeniority, qualityScore } from './signals';
import { classifyRole, detectSkills, displayTags, isTechRole } from './taxonomy';

export interface EnrichmentInput {
  title: string;
  company: string;
  description: string;
  location: string;
  sourceTags: string[];
  categories: string[];
  sourceLevel: string;
  applicantCountries: string[];
  /** The scraper marks records whose location list was never truncated (agent/normalize.py). */
  locationComplete?: boolean;
}
export type Enrichment = Pick<
  Job,
  | 'tags'
  | 'skills'
  | 'role'
  | 'countries'
  | 'worldwide'
  | 'regions'
  | 'geo'
  | 'locationLabel'
  | 'experience'
  | 'lang'
  | 'companySlug'
>;

/**
 * Older scraper runs kept at most 40 list entries, so an unmarked location with 40 or more parts
 * (41 when a country name contains a comma) may be truncated. Marked records are complete.
 */
const LIST_CAP = 40;

export function enrich(input: EnrichmentInput): Enrichment {
  const skills = detectSkills({
    title: input.title,
    description: input.description,
    tags: input.sourceTags,
    categories: input.categories,
  }).map((skill) => skill.slug);
  const role = classifyRole({
    title: input.title,
    categories: input.categories,
    tags: input.sourceTags,
  });
  const place = resolveEligibility(input.location, input.applicantCountries);
  const capped = !input.locationComplete && input.location.split(',').length >= LIST_CAP;
  const label = locationLabel(input.location, place, capped);
  const lang = detectLanguage(`${input.title}\n${input.description}`);
  return {
    tags: displayTags(skills, input.sourceTags),
    ...(skills.length ? { skills } : {}),
    ...(role ? { role } : {}),
    ...(place.countries.length ? { countries: place.countries } : {}),
    ...(place.worldwide ? { worldwide: true } : {}),
    ...(place.regions.length ? { regions: place.regions } : {}),
    ...(place.evidence ? { geo: place.evidence } : {}),
    ...(label !== input.location ? { locationLabel: label } : {}),
    experience: detectSeniority({
      title: input.title,
      sourceLevel: input.sourceLevel,
      description: input.description,
    }),
    ...(lang !== 'en' ? { lang } : {}),
    companySlug: companyKey(input.company),
  };
}

/** Quality needs the finished record (pay, logo, dates). */
export function jobQuality(job: Job): number {
  return qualityScore({
    tech: isTechRole(job.role),
    english: !job.lang,
    structuredPay: Boolean(job.salaryDetails),
    salaryText: Boolean(job.salary),
    logo: Boolean(job.companyLogo),
    knownEligibility: Boolean(job.countries?.length || job.worldwide),
    descriptionLength: job.description.length,
    skills: job.skills?.length ?? 0,
    seniority: Boolean(job.experience),
    published: Boolean(job.posted_at) && job.dateKind !== 'updated',
  });
}
