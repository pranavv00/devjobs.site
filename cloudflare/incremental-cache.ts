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
          built.lastModified = snapshot.freshUntil - BUILD_CLOCK_MAX_AGE;
          built.value.revalidate = BUILD_CLOCK_MAX_AGE / 1000;
        }
        return built;
      }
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
    const cache = await caches.open('devjobs-pages');
    await cache.delete(runtimeKey(key));
  },
} satisfies IncrementalCache;
