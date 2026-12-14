import { isIndexableJob } from './indexability';
import type { IndexedJob } from './job-files';
import { eligibilityLabel, jobPageTitle } from './seo';

const bySnapshot = new WeakMap<IndexedJob[], Map<string, string>>();

function qualifiers(jobs: IndexedJob[]) {
  const groups = new Map<string, IndexedJob[]>();
  for (const job of jobs) {
    if (!isIndexableJob(job)) continue;
    const title = jobPageTitle(job);
    const group = groups.get(title);
    if (group) group.push(job);
    else groups.set(title, [job]);
  }

  const result = new Map<string, string>();
  const used = new Set(groups.keys());
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const job of group) {
      const labels = [eligibilityLabel(job), job.posted_at.slice(0, 10), job.source];
      const label =
        labels.find(
          (value) => value && value.length <= 22 && !used.has(jobPageTitle(job, value)),
        ) ?? `Ref ${job.id}`;
      used.add(jobPageTitle(job, label));
      result.set(job.id, label);
    }
  }
  return result;
}

export function jobQualifier(job: IndexedJob, active: IndexedJob[]): string | undefined {
  let labels = bySnapshot.get(active);
  if (!labels) {
    labels = qualifiers(active);
    bySnapshot.set(active, labels);
  }
  return labels.get(job.id);
}
