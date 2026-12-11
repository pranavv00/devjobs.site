/**
 * Worker size guard. Last step of `npm run build:cloudflare` (after OpenNext and asset staging,
 * before any deploy). Bundles the Worker exactly as `wrangler deploy` would (`--dry-run
 * --outdir`), measures the upload the way wrangler reports it ("Total Upload: … / gzip: …": all
 * modules concatenated, then gzip), prints both sizes with the headroom, and fails the build when
 * a limit is exceeded.
 *
 * Limits (KiB, override per plan or budget):
 * - WORKER_GZIP_LIMIT_KIB, default 3072 (3 MiB, the historical free-plan figure). Warns above 80 %.
 *   Set to 0 to report gzip without enforcing it.
 * - WORKER_SIZE_LIMIT_KIB, default 65536: Cloudflare's documented uncompressed Worker limit
 *   (64 MiB on Free and Paid; https://developers.cloudflare.com/workers/platform/limits/).
 *
 * Static assets (including the job detail chunks) are uploaded separately and are not counted.
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const KIB = 1024;
const WARN_SHARE = 0.8;

function limit(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be a whole number of KiB, got "${raw}"`);
  return Number(raw);
}

async function bundle(): Promise<{ files: string[]; dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'devjobs-worker-size-'));
  const result = spawnSync('npx', ['wrangler', 'deploy', '--dry-run', '--outdir', dir], {
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout + result.stderr);
    throw new Error('wrangler deploy --dry-run failed; cannot measure the Worker');
  }
  const reported = /Total Upload: ([\d.]+) KiB \/ gzip: ([\d.]+) KiB/.exec(result.stdout);
  if (reported) console.log(`[worker-size] wrangler reports ${reported[0]}`);
  const files: string[] = [];
  for (const name of (await readdir(dir, { recursive: true })).sort()) {
    // Source maps and wrangler's README are written to --outdir but never uploaded.
    if (name.endsWith('.map') || name === 'README.md') continue;
    if ((await stat(join(dir, name))).isFile()) files.push(join(dir, name));
  }
  return { files, dir };
}

async function main() {
  const gzipLimit = limit('WORKER_GZIP_LIMIT_KIB', 3 * KIB);
  const sizeLimit = limit('WORKER_SIZE_LIMIT_KIB', 64 * KIB);
  const { files, dir } = await bundle();
  try {
    if (!files.length) throw new Error('wrangler produced no Worker modules');
    const contents = await Promise.all(files.map((file) => readFile(file)));
    const raw = Buffer.concat(contents);
    const size = raw.length / KIB;
    const gzip = gzipSync(raw).length / KIB;
    const line = (label: string, value: number, max: number) => {
      if (!max) return `${label} ${value.toFixed(0)} KiB (not enforced)`;
      const share = value / max;
      return `${label} ${value.toFixed(0)} KiB of ${max} KiB (${(share * 100).toFixed(0)} %, headroom ${(max - value).toFixed(0)} KiB)`;
    };
    console.log(`[worker-size] ${files.length} modules`);
    console.log(`[worker-size] ${line('gzip', gzip, gzipLimit)}`);
    console.log(`[worker-size] ${line('uncompressed', size, sizeLimit)}`);
    const failures: string[] = [];
    if (gzipLimit && gzip > gzipLimit)
      failures.push(
        `gzip ${gzip.toFixed(0)} KiB exceeds WORKER_GZIP_LIMIT_KIB=${gzipLimit}. Shrink the bundle (src/generated/job-index.json is the largest input) or raise the limit for your plan.`,
      );
    if (size > sizeLimit)
      failures.push(
        `uncompressed ${size.toFixed(0)} KiB exceeds WORKER_SIZE_LIMIT_KIB=${sizeLimit}; Cloudflare will reject the upload.`,
      );
    if (failures.length) {
      for (const failure of failures) console.error(`[worker-size] FAIL: ${failure}`);
      process.exitCode = 1;
      return;
    }
    for (const [value, max, label] of [
      [gzip, gzipLimit, 'gzip'],
      [size, sizeLimit, 'uncompressed'],
    ] as const)
      if (max && value > max * WARN_SHARE)
        console.warn(`[worker-size] WARNING: ${label} size is above 80 % of its limit.`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[worker-size] ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
