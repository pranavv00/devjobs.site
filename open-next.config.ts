/**
 * OpenNext adapter config for the Cloudflare Worker (`opennextjs-cloudflare build`).
 *
 * incrementalCache: our own cache (cloudflare/incremental-cache.ts). It serves the build's
 * prerendered pages from static assets and stores pages rendered at request time in the Cache API.
 * enableCacheInterception: a request whose page is in that cache is answered without going through
 * the Next.js server; a miss falls through to it.
 */
import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import incrementalCache from './cloudflare/incremental-cache';

export default defineCloudflareConfig({
  incrementalCache,
  enableCacheInterception: true,
});
