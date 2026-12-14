import { DEFAULT_FILTERS, filterJobs, type JobFilters, type JobSummary } from '@/shared/jobs';
import { CATEGORIES } from '@/shared/seo';

export function countMatching(jobs: JobSummary[], patch: Partial<JobFilters>, now?: number) {
  return filterJobs(jobs, { ...DEFAULT_FILTERS, ...patch }, now).length;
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
