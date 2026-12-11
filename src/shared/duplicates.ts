/**
 * Conservative cross-source duplicate grouping.
 *
 * Two listings are the same opening only when they share the canonical company key, the
 * normalised title AND the same eligibility (countries, named regions, worldwide flag). Employers
 * such as Canonical post one title per region as separate openings, so differing eligibility never
 * merges. A bucket is grouped only when every member comes from a different source; same-source
 * repeats may be distinct requisitions and are left alone.
 *
 * Build time assigns `dupGroup` + `dupRank`; runtime picks the best-ranked *active* member as the
 * primary (so an expired primary hands over to a live duplicate) and marks the rest.
 */
import { canSyndicate } from './sources';
import { stableId, type Job, type JobFacts, type JobSummary } from './jobs';

export function normalizedTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
}
export function eligibilityKey(
  job: Pick<JobSummary, 'countries' | 'worldwide'> & JobFacts,
): string {
  return [
    [...(job.countries ?? [])].sort().join(','),
    [...(job.regions ?? [])].sort().join(','),
    job.worldwide ? 'ww' : '',
  ].join('|');
}
export function duplicateKey(job: Job): string {
  return `${job.companySlug}|${normalizedTitle(job.title)}|${eligibilityKey(job)}`;
}

/** Deterministic preference: syndicatable source, structured pay, countries, logo, first seen. */
function preference(a: Job, b: Job): number {
  const score = (job: Job) => [
    canSyndicate(job) ? 0 : 1,
    job.salaryDetails ? 0 : 1,
    job.countries?.length ? 0 : 1,
    job.companyLogo ? 0 : 1,
  ];
  const [sa, sb] = [score(a), score(b)];
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
  return (
    (Date.parse(a.firstSeenAt ?? '') || Infinity) - (Date.parse(b.firstSeenAt ?? '') || Infinity) ||
    a.slug.localeCompare(b.slug)
  );
}

export interface DuplicateReport {
  groups: number;
  jobs: number;
  /** Buckets left ungrouped because one source contributed several listings. */
  skippedSameSource: number;
}

/** Build time: assign `dupGroup`/`dupRank` in place. */
export function assignDuplicateGroups(jobs: Job[]): DuplicateReport {
  const buckets = new Map<string, Job[]>();
  for (const job of jobs) {
    const key = duplicateKey(job);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(job);
    else buckets.set(key, [job]);
  }
  const report: DuplicateReport = { groups: 0, jobs: 0, skippedSameSource: 0 };
  for (const [key, members] of buckets) {
    if (members.length < 2) continue;
    if (new Set(members.map((job) => job.source)).size !== members.length) {
      report.skippedSameSource++;
      continue;
    }
    const group = stableId(key);
    members.sort(preference).forEach((job, rank) => {
      job.dupGroup = group;
      job.dupRank = rank;
    });
    report.groups++;
    report.jobs += members.length;
  }
  return report;
}

type Groupable = JobSummary & JobFacts;
/**
 * Runtime: set `duplicateOf` on non-primaries and `alsoListedOn` on primaries, in place.
 * The primary is the best-ranked active member, or the best-ranked member if all have expired.
 * Expects fresh objects (callers copy records before marking).
 */
export function markDuplicates<T extends Groupable>(jobs: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const job of jobs) {
    delete job.duplicateOf;
    delete job.alsoListedOn;
    if (!job.dupGroup) continue;
    const members = groups.get(job.dupGroup);
    if (members) members.push(job);
    else groups.set(job.dupGroup, [job]);
  }
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => (a.dupRank ?? 0) - (b.dupRank ?? 0));
    const primary = members.find((job) => !job.archived) ?? members[0];
    const others = members.filter((job) => job !== primary);
    const carriers = [...new Set(others.filter((job) => !job.archived).map((job) => job.source))];
    if (carriers.length) primary.alsoListedOn = carriers;
    for (const job of others) job.duplicateOf = primary.slug;
  }
  return jobs;
}
