export type AnalyticsProvider = 'vercel' | 'cloudflare' | 'none';

export const CLOUDFLARE_BEACON_URL = 'https://static.cloudflareinsights.com/beacon.min.js';
export const CLOUDFLARE_ANALYTICS_TOKEN = process.env.NEXT_PUBLIC_CF_WEB_ANALYTICS_TOKEN || '';

/**
 * Page-view analytics for this deployment. Vercel Web Analytics only works when hosted on
 * Vercel; elsewhere set NEXT_PUBLIC_CF_WEB_ANALYTICS_TOKEN (inlined at build time) to use
 * Cloudflare Web Analytics.
 */
export function analyticsProvider(
  cloudflareToken = CLOUDFLARE_ANALYTICS_TOKEN,
  onVercel = Boolean(process.env.VERCEL),
): AnalyticsProvider {
  if (cloudflareToken) return 'cloudflare';
  if (onVercel) return 'vercel';
  return 'none';
}

/** Routes that rewrite their URL client-side with search parameters (see JobSearch). */
const CLIENT_QUERY_ROUTES = ['/jobs'];

/**
 * Cloudflare's beacon reports the full page URL, including the query string, whenever it sends,
 * and it cannot be filtered like Vercel's `beforeSend`. Only load it where the URL can never hold
 * search text, and with SPA tracking off, so searches and filters are never sent.
 */
export function canLoadCloudflareBeacon(
  location: { pathname: string; search: string },
  doNotTrack: string | null | undefined,
): boolean {
  return doNotTrack !== '1' && !location.search && !CLIENT_QUERY_ROUTES.includes(location.pathname);
}
