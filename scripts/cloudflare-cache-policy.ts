import { BUILD_CLOCK_MAX_AGE } from '../src/shared/catalog-clock';
import { getRouteCacheKey } from '@opennextjs/aws/utils/routeCacheKey.js';

export const POLICY_ASSET = '/cdn-cgi/devjobs/cache-policy.json';
export const ROUTE_NAMES_ASSET = '/cdn-cgi/devjobs/route-names.json';

export interface CachePolicy {
  freshUntil: number;
  timedOwners: string[];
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
