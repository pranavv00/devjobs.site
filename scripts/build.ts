/**
 * Build entrypoint for `npm run build`.
 *
 * Cloudflare Workers Builds defaults its build command to `npm run build` before running
 * `npx wrangler deploy`. When `WORKERS_CI` is set and OpenNext has not already entered its inner
 * Next.js build (`NEXT_PRIVATE_STANDALONE`), build the OpenNext Worker bundle and stage assets.
 *
 * On Cloudflare this script runs twice:
 * 1. `npm run build` -> here -> `npm run build:cloudflare` (OpenNext, asset staging, size check).
 * 2. OpenNext runs `npm run build` again with NEXT_PRIVATE_STANDALONE=true -> here -> plain
 *    `next build` with DEVJOBS_PRERENDER=all (src/shared/hub-config.ts), so the Worker serves the
 *    whole catalog from prerendered pages.
 * Each `npm run build` also runs `prebuild` (scripts/build-job-data.ts) first.
 */
import { spawnSync } from 'node:child_process';

const truthy = (value: string | undefined) => Boolean(value) && value !== '0' && value !== 'false';

// Workers Builds does not always expose WORKERS_CI to the build command, so also detect its
// build image (HOME=/opt/buildhome). Set DEVJOBS_TARGET=cloudflare|next to force a target.
const target = process.env.DEVJOBS_TARGET;
const onCloudflareBuild =
  target === 'cloudflare' ||
  (target !== 'next' &&
    !truthy(process.env.VERCEL) &&
    (truthy(process.env.WORKERS_CI) ||
      truthy(process.env.CF_PAGES) ||
      Boolean(process.env.WORKERS_CI_BUILD_UUID) ||
      (process.env.HOME ?? '').startsWith('/opt/buildhome')));

const useOpenNext = onCloudflareBuild && !process.env.NEXT_PRIVATE_STANDALONE;
const [command, args] = useOpenNext
  ? ['npm', ['run', 'build:cloudflare']]
  : ['next', ['build', '--webpack']];

console.log(`[build] target: ${useOpenNext ? 'Cloudflare (OpenNext)' : 'Next.js'}`);

const result = spawnSync(command, args, {
  env: process.env.NEXT_PRIVATE_STANDALONE
    ? { ...process.env, DEVJOBS_PRERENDER: 'all' }
    : process.env,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
