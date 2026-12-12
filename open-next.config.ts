import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import incrementalCache from './cloudflare/incremental-cache';

export default defineCloudflareConfig({
  incrementalCache,
  enableCacheInterception: true,
});
