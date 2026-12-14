import { getActiveJobs, getAllJobs, getClosedSnapshotJobs } from '../src/shared/data';
import { duplicateKey } from '../src/shared/duplicates';
import { DAY, hasOutlierAnnualUsd } from '../src/shared/jobs';
import { isIndexableJob } from '../src/shared/indexability';
import { canSyndicate } from '../src/shared/sources';

const active = getActiveJobs();
const now = Date.now();
const seen = new Set<string>();
const repeats = new Set<string>();
const sources: Record<string, { active: number; olderThanWeek: number; unknown: number }> =
  Object.create(null);
const questionablePay: string[] = [];
const invalid: string[] = [];
const ids = new Set<string>();
for (const job of active) {
  const source = (sources[job.source] ??= { active: 0, olderThanWeek: 0, unknown: 0 });
  source.active++;
  if (!job.lastConfirmedOpen) source.unknown++;
  else if (now - Date.parse(job.lastConfirmedOpen) >= 7 * DAY) source.olderThanWeek++;
  if (job.salaryDetails && hasOutlierAnnualUsd(job.salaryDetails)) questionablePay.push(job.slug);
  const key = duplicateKey(job);
  if (seen.has(key)) repeats.add(key);
  seen.add(key);
  if (
    ids.has(job.id) ||
    !/^https?:\/\//.test(job.applyUrl || job.url) ||
    job.duplicateOf ||
    job.archived
  )
    invalid.push(job.slug);
  ids.add(job.id);
}
console.log(
  JSON.stringify(
    {
      active: active.length,
      indexable: active.filter(isIndexableJob).length,
      eligibleForFeeds: active.filter(isIndexableJob).filter(canSyndicate).length,
      closedSinceRefresh: getClosedSnapshotJobs().length,
      foldedDuplicates: getAllJobs().length - active.length,
      repeatedCompanyTitleAndEligibilityGroups: repeats.size,
      questionablePay,
      sources,
      invalid,
    },
    null,
    2,
  ),
);
if (!active.length || invalid.length) process.exitCode = 1;
