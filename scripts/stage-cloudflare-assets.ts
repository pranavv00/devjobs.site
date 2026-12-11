/**
 * Copy generated job detail chunks, closed-listing shards and OpenNext's prerender cache into the
 * Worker's static assets after `opennextjs-cloudflare build` (scripts/cloudflare-assets.ts).
 * Assets under `cdn-cgi/` are readable through the ASSETS binding but never served publicly.
 */
import { stageWorkerAssets } from './cloudflare-assets';

stageWorkerAssets().catch((error) => {
  console.error(error);
  process.exit(1);
});
