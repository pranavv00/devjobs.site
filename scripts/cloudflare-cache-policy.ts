/**
 * Cache policy for cloudflare/incremental-cache.ts, computed at build time by
 * scripts/cloudflare-assets.ts from the job index and .next/prerender-manifest.json and written to
 * a Worker-only asset (POLICY_ASSET). The Worker imports this module for the asset paths and type.
 */
import { BUILD_CLOCK_MAX_AGE } from '../src/shared/catalog-clock';
import { getRouteCacheKey } from '@opennextjs/aws/utils/routeCacheKey.js';

export const POLICY_ASSET = '/cdn-cgi/devjobs/cache-policy.json';
export const ROUTE_NAMES_ASSET = '/cdn-cgi/devjobs/route-names.json';

export interface CachePolicy {
  /** Epoch ms: catalog generation time + BUILD_CLOCK_MAX_AGE. Build copies serve until then. */
  freshUntil: number;
  /** Cache-key owners (`/route-cache/<kind>/<sha256>`) of routes with a numeric revalidate. */
  timedOwners: string[];
  /** Cache key of the prebuilt 404 page, served for URLs that cannot resolve. */
  notFoundKey: string;
}

interface PrerenderedRoute {
  routeType: 'page' | 'route';
  srcRoute: string | null;
  initialRevalidateSeconds: number | false;
}

/** One entry per route template, shared by all pages built from the same snapshot. */
export function cachePolicy(
  generatedAt: string,
  routes: Record<string, PrerenderedRoute>,
): CachePolicy {
  const freshUntil = Date.parse(generatedAt) + BUILD_CLOCK_MAX_AGE;
  if (!Number.isFinite(freshUntil)) throw new Error('Invalid catalog generation time');
  const owners = new Set<string>();
  for (const [path, route] of Object.entries(routes)) {
    if (typeof route.initialRevalidateSeconds !== 'number') continue;
    // Rebuild the owner the way OpenNext does: the app entry `<route>/page` or `<route>/route`
    // (`/` becomes `/page`). This matches only while src/app has no route groups `(x)` or
    // parallel slots `@x`, which would be part of the real entry name.
    const base = (route.srcRoute ?? path).replace(/\/$/, '');
    const key = getRouteCacheKey('/', {
      kind: route.routeType === 'page' ? 'APP_PAGE' : 'APP_ROUTE',
      sourceRoute: `${base}/${route.routeType}`,
    });
    owners.add(key.split('/$/')[0]);
  }
  return {
    freshUntil,
    timedOwners: [...owners],
    notFoundKey: getRouteCacheKey('/_not-found', {
      kind: 'APP_PAGE',
      sourceRoute: '/_not-found/page',
    }),
  };
}
