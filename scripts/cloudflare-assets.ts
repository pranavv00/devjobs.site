/**
 * Worker-only static assets staged after `opennextjs-cloudflare build` (see
 * stage-cloudflare-assets.ts). Assets under `cdn-cgi/` are readable through the ASSETS binding
 * but never served publicly.
 *
 * Also writes the two files cloudflare/incremental-cache.ts reads: cache-policy.json (see
 * cloudflare-cache-policy.ts) and route-names.json: the job slugs and ID suffixes that can still
 * resolve (open and closed listings) plus the prerendered company, remote-jobs and salary paths.
 */
import { access, cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { JOB_DETAILS_ASSET_PATH, JOB_DETAILS_DIR, JOB_INDEX_FILE } from '../src/shared/job-files';
import { cachePolicy, ROUTE_NAMES_ASSET, POLICY_ASSET } from './cloudflare-cache-policy';
import {
  CLOSED_JOBS_ASSET_PATH,
  CLOSED_JOBS_DIR,
  type ClosedShard,
} from '../src/shared/closed-jobs';
import { decodeIndex } from '../src/shared/job-codec';
import { legacyJobSlug } from '../src/shared/jobs';

/**
 * Where OpenNext's static-assets incremental cache (open-next.config.ts) reads prerendered pages
 * and route handlers: `.open-next/assets/cdn-cgi/_next_cache`
 * (@opennextjs/cloudflare overrides/incremental-cache/static-assets-incremental-cache.js).
 * OpenNext copies them there only in its own `deploy`/`upload`/`populateCache` commands; Workers
 * Builds runs `wrangler deploy`, so without this step nothing prerendered is ever served and
 * every page renders on every request.
 */
export const PRERENDER_CACHE_SOURCE = '.open-next/cache';
export const PRERENDER_CACHE_ASSET_PATH = '/cdn-cgi/_next_cache';

async function stage(root: string, source: string, assetPath: string) {
  const target = join(root, '.open-next/assets', assetPath);
  await mkdir(target, { recursive: true });
  await cp(join(root, source), target, { recursive: true });
  return (await readdir(target)).length;
}

export async function stageWorkerAssets(
  root = '.',
  log: (line: string) => void = (line) => console.log(line),
) {
  try {
    await access(join(root, PRERENDER_CACHE_SOURCE));
  } catch {
    throw new Error(
      `No prerender cache at ${PRERENDER_CACHE_SOURCE}: run \`opennextjs-cloudflare build\` first`,
    );
  }
  for (const [source, assetPath, label] of [
    [JOB_DETAILS_DIR, JOB_DETAILS_ASSET_PATH, 'job detail chunks'],
    [CLOSED_JOBS_DIR, CLOSED_JOBS_ASSET_PATH, 'closed-listing shards'],
    [PRERENDER_CACHE_SOURCE, PRERENDER_CACHE_ASSET_PATH, 'prerender cache build(s)'],
  ] as const) {
    const count = await stage(root, source, assetPath);
    log(`Staged ${count} ${label} in .open-next/assets${assetPath}`);
  }
  const index = JSON.parse(await readFile(join(root, JOB_INDEX_FILE), 'utf8'));
  const manifest = JSON.parse(await readFile(join(root, '.next/prerender-manifest.json'), 'utf8'));
  // The index file is still encoded here, but `generatedAt` is a plain top-level field.
  const policy = cachePolicy(index.generatedAt, manifest.routes);
  await writeFile(join(root, '.open-next/assets', POLICY_ASSET), JSON.stringify(policy));

  // On a job cache miss, preserve ID, old title and stale slug lookups. Any URL ending in
  // the last component of a known ID may be a stale slug, including IDs containing hyphens.
  const names = new Set(
    Object.keys(manifest.routes).filter((path) =>
      /^\/(companies|remote-jobs|salaries)\//.test(path),
    ),
  );
  function record({ id, slug }: { id: string; slug: string }) {
    names.add(id.slice(id.lastIndexOf('-') + 1));
    if (!slug.endsWith(`-${id}`)) names.add(slug);
  }
  for (const job of decodeIndex(index)) {
    record(job);
    names.add(legacyJobSlug(job));
  }
  for (const file of await readdir(join(root, CLOSED_JOBS_DIR))) {
    const shard: ClosedShard = JSON.parse(
      await readFile(join(root, CLOSED_JOBS_DIR, file), 'utf8'),
    );
    Object.values(shard).forEach(record);
  }
  await writeFile(join(root, '.open-next/assets', ROUTE_NAMES_ASSET), JSON.stringify([...names]));
}
