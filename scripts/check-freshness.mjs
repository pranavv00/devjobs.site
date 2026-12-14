import { pathToFileURL } from 'node:url';

export function checkFreshness(status, now = Date.now()) {
  if (!Number.isSafeInteger(status?.activeJobs) || status.activeJobs < 1)
    throw new Error('No active listings reported');
  const seen = typeof status.snapshotAt === 'string' ? Date.parse(status.snapshotAt) : NaN;
  if (!Number.isFinite(seen) || seen > now + 300_000)
    throw new Error('Missing or invalid snapshotAt from the deployed catalog');
  if (now - seen >= 36 * 3_600_000)
    throw new Error(`No source update for 36 hours. Last seen: ${status.snapshotAt}`);
}

async function main() {
  const origin = process.argv[2] || 'https://www.devjobs.site';
  const get = async (path) => {
    const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
    return response.json();
  };
  const status = await get('/api/status');
  checkFreshness(status);
  const page = await get('/api/jobs?limit=1');
  if (!page.jobs?.[0]?.slug || !page.total)
    throw new Error('The public jobs API returned no listings');
  console.log(
    `${status.activeJobs} jobs. Last source update ${status.snapshotAt}. Build ${status.commit ?? 'local'}.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
