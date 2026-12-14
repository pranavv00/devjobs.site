/**
 * OpenNext incremental cache for the Worker (wired up in open-next.config.ts). Two layers:
 * - Build layer: prerendered pages and route handlers, read through OpenNext's read-only
 *   static-assets cache from .open-next/assets/cdn-cgi/_next_cache (staged by
 *   scripts/cloudflare-assets.ts).
 * - Runtime layer: the Workers Cache API (`devjobs-pages`), for pages rendered at request time. It
 *   is local to one data center and keyed by build ID, so a new deploy starts empty.
 *
 * Cache keys look like `/route-cache/<kind>/<sha256 of the source route>/$/<path>` (see
 * @opennextjs/aws utils/routeCacheKey.js). The part before `/$/` is the route's owner.
 *
 * Routes with a numeric `revalidate` ("timed owners", see scripts/cloudflare-cache-policy.ts) are
 * served from the build layer until `freshUntil` = catalog generation time + BUILD_CLOCK_MAX_AGE,
 * the same moment catalog.ts#catalogNow stops trusting the build clock. After that the build layer
 * is skipped and those pages render into the runtime layer. Other entries always try the build
 * layer first.
 */
import { getCloudflareContext } from '@opennextjs/cloudflare';
import staticAssets from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache';
import type {
  CacheEntryType,
  CacheValue,
  IncrementalCache,
  WithLastModified,
} from '@opennextjs/aws/types/overrides.js';
import {
  POLICY_ASSET,
  ROUTE_NAMES_ASSET,
  type CachePolicy,
} from '../scripts/cloudflare-cache-policy';
import { BUILD_CLOCK_MAX_AGE } from '../src/shared/catalog-clock';

// Read once per isolate from Worker-only assets written by scripts/cloudflare-assets.ts.
let policy: CachePolicy | undefined;
let routeNames: Set<string> | undefined;

async function readAsset<T>(path: string): Promise<T> {
  const response = await getCloudflareContext().env.ASSETS.fetch(`https://assets.local${path}`);
  if (!response.ok) throw new Error(`Unable to load ${path}: HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

// Cache API entries live in the local data center and belong to exactly one deploy.
function runtimeKey(key: string, type = 'cache') {
  const buildId = process.env.OPEN_NEXT_BUILD_ID;
  if (!buildId) throw new Error('Missing OpenNext build ID for the writable page cache');
  const url = new URL(`https://cache.local/${encodeURIComponent(buildId)}/${type}`);
  url.searchParams.set('key', key);
  return url.href;
}

// OpenNext queues a refresh when one second or less remains after rounding the entry's age.
const EXPIRY_MARGIN_MS = 2000;

export default {
  name: 'devjobs-snapshot-cache',
  async get<T extends CacheEntryType = 'cache'>(key: string, type?: T) {
    const snapshot = (policy ??= await readAsset<CachePolicy>(POLICY_ASSET));
    const timed = snapshot.timedOwners.includes(key.split('/$/')[0]);
    if (!timed || snapshot.freshUntil - Date.now() > EXPIRY_MARGIN_MS) {
      const built = await staticAssets.get<T>(key, type);
      if (built?.value) {
        if (timed) {
          // Make the build copy expire exactly at `freshUntil` instead of after the route's own
          // revalidate (e.g. one hour), in step with catalogNow leaving the build clock.
          built.lastModified = snapshot.freshUntil - BUILD_CLOCK_MAX_AGE;
          built.value.revalidate = BUILD_CLOCK_MAX_AGE / 1000;
        }
        return built;
      }
      // Not prerendered. A job, company, remote-jobs or salary URL that cannot resolve to anything
      // in this build gets the prebuilt 404 page without a render. Job URLs may still be IDs, stale
      // or legacy slugs, so they are checked against route-names.json; the other three must be
      // prerendered paths.
      const path = key.split('/$/')[1];
      if (timed && path && /^(jobs|companies|remote-jobs|salaries)\//.test(path)) {
        routeNames ??= new Set(await readAsset<string[]>(ROUTE_NAMES_ASSET));
        const slug = path.slice('jobs/'.length);
        const mayResolve = path.startsWith('jobs/')
          ? routeNames.has(slug) || routeNames.has(slug.slice(slug.lastIndexOf('-') + 1))
          : routeNames.has(`/${path}`);
        if (!mayResolve) return staticAssets.get<T>(snapshot.notFoundKey, type);
      }
    }
    // Runtime layer. An entry within EXPIRY_MARGIN_MS of its revalidate time is a miss, so the
    // page renders now instead of being served stale with a queued refresh (no revalidation queue
    // is configured in open-next.config.ts).
    const cache = await caches.open('devjobs-pages');
    const hit = await cache.match(runtimeKey(key, type));
    if (!hit) return null;
    const entry = (await hit.json()) as WithLastModified<CacheValue<T>>;
    const ttl = entry.value?.revalidate;
    if (
      typeof ttl === 'number' &&
      (entry.lastModified ?? 0) + ttl * 1000 - Date.now() <= EXPIRY_MARGIN_MS
    )
      return null;
    return entry;
  },
  async set(key, value, type) {
    // No numeric revalidate: keep for an hour. revalidate 0 means never cache.
    const ttl = typeof value.revalidate === 'number' ? value.revalidate : 3600;
    if (ttl <= 0) return;
    const cache = await caches.open('devjobs-pages');
    await cache.put(
      runtimeKey(key, type),
      Response.json(
        { value: { ...value, revalidate: ttl }, lastModified: Date.now() },
        { headers: { 'Cache-Control': `max-age=${ttl}` } },
      ),
    );
  },
  async delete(key) {
    // OpenNext passes no type here, so only the default 'cache' entry is removed.
    const cache = await caches.open('devjobs-pages');
    await cache.delete(runtimeKey(key));
  },
} satisfies IncrementalCache;
