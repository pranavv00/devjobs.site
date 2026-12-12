/**
 * Read-only aggregates for page furniture (hero facts, counts beside links, facet counts).
 * Every number is derived from the same catalog and the same `filterJobs` used for results,
 * so a count beside a link always equals what the link shows.
 */
import { DEFAULT_FILTERS, filterJobs, type JobFilters, type JobSummary } from '@/shared/jobs';
import { CATEGORIES } from '@/shared/seo';

export function countMatching(jobs: JobSummary[], patch: Partial<JobFilters>, now?: number) {
  return filterJobs(jobs, { ...DEFAULT_FILTERS, ...patch }, now).length;
}

export function newestDate(jobs: JobSummary[]): string {
  let newest = '';
  let best = -Infinity;
  for (const job of jobs) {
    const time = Date.parse(job.posted_at);
    if (time > best) {
      best = time;
      newest = job.posted_at;
    }
  }
  return newest;
}

export function sourceCounts(jobs: JobSummary[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const job of jobs) counts.set(job.source, (counts.get(job.source) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** "Remote data analyst jobs" → "Data analyst jobs". */
export function categoryLabel(title: string): string {
  const short = title.replace(/^Remote /, '');
  return short.charAt(0).toUpperCase() + short.slice(1);
}

export function categoryLinks(jobs: JobSummary[]) {
  return CATEGORIES.map((category) => ({
    href: `/q/${category.slug}`,
    label: categoryLabel(category.title),
    count: countMatching(jobs, { query: category.query }),
  }));
}

export function catalogFacts(jobs: JobSummary[]) {
  return {
    total: jobs.length,
    sources: new Set(jobs.map((job) => job.source)).size,
    withSalary: jobs.filter((job) => job.salary).length,
    newest: newestDate(jobs),
  };
}

const FACETS = ['experience', 'employmentType', 'days', 'salary', 'source'] as const;
type Facet = (typeof FACETS)[number];

/**
 * Counts for each facet option given the other active filters. Query and location (the
 * expensive text matching) are applied once; facets are then counted on that subset.
 */
export function facetCounts(
  jobs: JobSummary[],
  filters: JobFilters,
  options: Record<Facet, string[]>,
  now = Date.now(),
): Record<Facet, Record<string, number>> {
  const base = filterJobs(
    jobs,
    { ...DEFAULT_FILTERS, query: filters.query, location: filters.location },
    now,
  );
  const result = {} as Record<Facet, Record<string, number>>;
  for (const facet of FACETS) {
    const others: JobFilters = { ...filters, query: '', location: '', sort: 'newest' };
    result[facet] = {};
    for (const value of options[facet]) {
      const patch =
        facet === 'salary'
          ? { salary: value === '1' }
          : ({ [facet]: value } as Partial<JobFilters>);
      result[facet][value] = filterJobs(base, { ...others, ...patch }, now).length;
    }
  }
  return result;
}
