import assert from 'node:assert/strict';
import test from 'node:test';
import { getRouteCacheKey } from '@opennextjs/aws/utils/routeCacheKey.js';
import pageCache from '../cloudflare/incremental-cache';
import { cachePolicy, POLICY_ASSET, ROUTE_NAMES_ASSET } from '../scripts/cloudflare-cache-policy';
import { BUILD_CLOCK_MAX_AGE } from '../src/shared/catalog-clock';

test('serves the published snapshot past one hour and uses the writable cache after expiry', async (t) => {
  const hour = 3_600_000;
  const builtAt = Date.now() - 2 * hour;
  const route = '/companies/[slug]';
  const key = getRouteCacheKey('/companies/demo', {
    kind: 'APP_PAGE',
    sourceRoute: `${route}/page`,
  });
  const policy = cachePolicy(new Date(builtAt).toISOString(), {
    '/companies/demo': { routeType: 'page', srcRoute: route, initialRevalidateSeconds: 3600 },
    '/jobs/known-12345678': {
      routeType: 'page',
      srcRoute: '/jobs/[slug]',
      initialRevalidateSeconds: 3600,
    },
  });
  let reads = 0;
  const assets = {
    async fetch(input: string) {
      const path = new URL(input).pathname;
      if (path === POLICY_ASSET) return Response.json(policy);
      if (path === ROUTE_NAMES_ASSET) return Response.json(['old-title', '12345678']);
      if (path.endsWith('_not-found.cache'))
        return Response.json({ type: 'app', meta: { status: 404 } });
      if (path.includes('/jobs/')) return new Response(null, { status: 404 });
      reads++;
      return Response.json({ type: 'app', html: 'built' });
    },
  };
  const stored = new Map<string, Response>();
  const cache = {
    match: async (key: string) => stored.get(key)?.clone(),
    put: async (key: string, response: Response) => stored.set(key, response),
    delete: async (key: string) => stored.delete(key),
  };
  const context = Symbol.for('__cloudflare-context__');
  const buildId = process.env.OPEN_NEXT_BUILD_ID;
  process.env.OPEN_NEXT_BUILD_ID = 'one';
  Object.defineProperty(globalThis, context, {
    configurable: true,
    value: { env: { ASSETS: assets } },
  });
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: { open: async () => cache },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, context);
    Reflect.deleteProperty(globalThis, 'caches');
    if (buildId === undefined) delete process.env.OPEN_NEXT_BUILD_ID;
    else process.env.OPEN_NEXT_BUILD_ID = buildId;
  });
  const built = await pageCache.get(key);
  assert.equal(built?.lastModified, builtAt);
  assert.equal(built?.value?.revalidate, BUILD_CLOCK_MAX_AGE / 1000);
  assert.equal(reads, 1);

  const job = (slug: string) =>
    getRouteCacheKey(`/jobs/${slug}`, {
      kind: 'APP_PAGE',
      sourceRoute: '/jobs/[slug]/page',
    });
  const missing = (await pageCache.get(job('unknown-00000000')))?.value;
  assert.equal(missing?.type === 'app' && missing.meta?.status, 404);
  for (const alias of ['old-title', '12345678', 'stale-title-12345678'])
    assert.equal(await pageCache.get(job(alias)), null);

  const now = t.mock.method(Date, 'now', () => policy.freshUntil + 1);
  assert.equal(await pageCache.get(key), null);
  await pageCache.set(key, { type: 'app', html: 'updated', revalidate: 3600 }, 'cache');
  assert.equal((await pageCache.get(key))?.value?.type, 'app');
  assert.equal(reads, 1);
  process.env.OPEN_NEXT_BUILD_ID = 'two';
  assert.equal(await pageCache.get(key), null);
  process.env.OPEN_NEXT_BUILD_ID = 'one';
  now.mock.mockImplementation(() => policy.freshUntil + hour);
  assert.equal(await pageCache.get(key), null);
  await pageCache.delete(key);
  assert.equal(stored.size, 0);
});
