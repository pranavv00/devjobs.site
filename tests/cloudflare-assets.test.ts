import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { stageWorkerAssets } from '../scripts/cloudflare-assets';
import { encodeIndex } from '../src/shared/job-codec';

function put(root: string, path: string, body = '{}') {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'devjobs-cf-assets-'));
  put(root, 'src/generated/job-details/0.json', '[]');
  put(root, 'src/generated/closed-jobs/ab.json');
  put(
    root,
    'src/generated/job-index.json',
    JSON.stringify(encodeIndex([], '2026-12-11T00:00:00Z')),
  );
  put(
    root,
    '.next/prerender-manifest.json',
    JSON.stringify({
      routes: {
        '/': { routeType: 'page', srcRoute: '/', initialRevalidateSeconds: 3600 },
        '/jobs/demo': {
          routeType: 'page',
          srcRoute: '/jobs/[slug]',
          initialRevalidateSeconds: 3600,
        },
        '/api/status': {
          routeType: 'route',
          srcRoute: '/api/status',
          initialRevalidateSeconds: false,
        },
      },
    }),
  );
  // What `opennextjs-cloudflare build` leaves for prerendered pages and route handlers.
  put(root, '.open-next/cache/BUILD/route-cache/APP_PAGE/h/$/index.cache', '{"html":"home"}');
  mkdirSync(join(root, '.open-next/assets'), { recursive: true });
  return root;
}

// Prerendered pages are only served on Workers when OpenNext's static-assets incremental cache
// can read them from .open-next/assets/cdn-cgi/_next_cache. `wrangler deploy` (Workers Builds)
// does not run OpenNext's populateCache, so the build must stage them or every page renders on
// every request (and /api/status reports no build time).
test('stages the prerender cache where the static-assets incremental cache reads it', async () => {
  const root = fixture();
  try {
    await stageWorkerAssets(root, () => {});
    const staged = join(
      root,
      '.open-next/assets/cdn-cgi/_next_cache/BUILD/route-cache/APP_PAGE/h/$/index.cache',
    );
    assert.equal(readFileSync(staged, 'utf8'), '{"html":"home"}');
    assert.ok(existsSync(join(root, '.open-next/assets/cdn-cgi/devjobs/job-details/0.json')));
    assert.ok(existsSync(join(root, '.open-next/assets/cdn-cgi/devjobs/closed-jobs/ab.json')));
    const policy = JSON.parse(
      readFileSync(join(root, '.open-next/assets/cdn-cgi/devjobs/cache-policy.json'), 'utf8'),
    );
    assert.equal(policy.timedOwners.length, 2);
    assert.ok(
      policy.timedOwners.every((key: string) =>
        /^\/route-cache\/APP_PAGE\/[a-f0-9]{64}$/.test(key),
      ),
    );
    assert.equal(policy.freshUntil, Date.parse('2026-12-12T12:00:00Z'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('fails when the OpenNext build left no prerender cache', async () => {
  const root = fixture();
  try {
    rmSync(join(root, '.open-next/cache'), { recursive: true });
    await assert.rejects(
      stageWorkerAssets(root, () => {}),
      /prerender cache/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
