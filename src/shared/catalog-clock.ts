// Its own module with no imports: cloudflare/incremental-cache.ts and
// scripts/cloudflare-cache-policy.ts need this constant without bundling the job index that
// catalog.ts imports. Listings refresh every 12 hours (.github/workflows/scrape.yml).

/** After three missed refreshes, listing visibility follows the real clock again. */
export const BUILD_CLOCK_MAX_AGE = 36 * 60 * 60 * 1000;
