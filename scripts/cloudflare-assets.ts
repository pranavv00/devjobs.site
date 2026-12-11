/**
 * Worker-only static assets staged after `opennextjs-cloudflare build` (see
 * stage-cloudflare-assets.ts). Assets under `cdn-cgi/` are readable through the ASSETS binding
 * but never served publicly.
 */
import { access, cp, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { JOB_DETAILS_ASSET_PATH, JOB_DETAILS_DIR } from '../src/shared/job-files';
import { CLOSED_JOBS_ASSET_PATH, CLOSED_JOBS_DIR } from '../src/shared/closed-jobs';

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
}
