import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import staticAssetsIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache';

// Job data only changes when the scraper commits a new snapshot, which triggers a redeploy, so
// serving prerendered pages from static assets is enough; no R2/KV cache or queue is needed.
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
});
