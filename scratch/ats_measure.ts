/**
 * TEMPORARY (removed before merge): measures src/lib/jobs.json with the app's own code, for the
 * PR's Before/After. Run once on the committed snapshot and once after the ATS scrape.
 * Usage: npx tsx scratch/ats_measure.ts <label>
 */
import { statSync } from 'node:fs';
import { getActiveJobs, getAllJobs } from '../src/shared/data';
import { filterJobs, filtersFromParams } from '../src/shared/jobs';
import { facetCounts } from '../src/shared/facets';
import { normalizedTitle } from '../src/shared/duplicates';

const label = process.argv[2] || 'run';
const ATS = new Set(['Greenhouse', 'Lever', 'Ashby']);
const all = getAllJobs();
const active = getActiveJobs();
const bySource: Record<string, { open: number; shown: number; hiddenAsDuplicate: number }> = {};
for (const job of all) {
  const row = (bySource[job.source] ??= { open: 0, shown: 0, hiddenAsDuplicate: 0 });
  row.open++;
  if (job.duplicateOf) row.hiddenAsDuplicate++;
  else row.shown++;
}
// ATS listings still shown next to an older listing with the same company and title: the pairs
// duplicates.ts did not fold (different eligibility, or one source posting the title twice).
const key = (j: { company: string; title: string }) =>
  `${j.company.toLowerCase().trim()}|${normalizedTitle(j.title)}`;
const otherKeys = new Set(active.filter((j) => !ATS.has(j.source)).map(key));
const shownTwins = active.filter((j) => ATS.has(j.source) && otherKeys.has(key(j)));

const queries = [
  '',
  'q=react',
  'q=python&experience=senior',
  'remote=worldwide',
  'salary=1&days=7',
];
const timing: Record<string, number> = {};
for (const query of queries) {
  const filters = filtersFromParams(new URLSearchParams(query));
  for (let i = 0; i < 5; i++) {
    filterJobs(active, filters);
    facetCounts(active, filters);
  }
  const runs: number[] = [];
  for (let i = 0; i < 40; i++) {
    const start = performance.now();
    filterJobs(active, filters);
    facetCounts(active, filters);
    runs.push(performance.now() - start);
  }
  runs.sort((a, b) => a - b);
  timing[query || '(none)'] = Math.round(runs[20] * 100) / 100;
}
const out = {
  label,
  snapshotBytes: statSync('src/lib/jobs.json').size,
  open: all.length,
  shown: active.length,
  bySource,
  atsShownWithSameCompanyTitleElsewhere: shownTwins.length,
  twinSamples: shownTwins
    .slice(0, 8)
    .map((j) => `${j.source}: ${j.company} / ${j.title} / ${j.location}`),
  medianFilterPlusFacetsMs: timing,
};
console.log(JSON.stringify(out));
