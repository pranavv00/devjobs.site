const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  // strict-origin (not ...-when-cross-origin): search URLs never become the next page's referrer.
  { key: 'Referrer-Policy', value: 'strict-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  {
    key: 'Content-Security-Policy',
    value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  },
];

/**
 * Next.js streams `generateMetadata` output into <body> for clients it does not recognise as
 * "HTML-limited" bots. Crawlers that do not run JavaScript should get metadata in <head>, so the
 * option lists them. Setting `htmlLimitedBots` replaces Next's default list, so the default is
 * repeated verbatim (node_modules/next/dist/shared/lib/router/utils/html-bots.js, Next 16.4) and
 * the AI crawlers and fetchers are added. tests/seo.test.ts fails if Next's default changes and
 * this copy no longer contains it, and if a crawler welcomed in robots.txt (AI_AGENTS in
 * src/shared/seo.ts) is missing here.
 */
export const NEXT_DEFAULT_HTML_LIMITED_BOTS =
  '[\\w-]+-Google|Google-[\\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight';
export const AI_HTML_LIMITED_BOTS = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'GPTBot',
  'Claude-SearchBot',
  'Claude-User',
  'ClaudeBot',
  'PerplexityBot',
  'Perplexity-User',
  'Amazonbot',
  'DuckAssistBot',
  'MistralAI-User',
  'meta-externalagent',
  'meta-externalfetcher',
  'CCBot',
];
export const htmlLimitedBots = new RegExp(
  `${NEXT_DEFAULT_HTML_LIMITED_BOTS}|${AI_HTML_LIMITED_BOTS.join('|')}`,
  'i',
);

/**
 * Bare domain → www redirect. OFF unless CANONICAL_HOST_REDIRECT=1 is set when the site is built.
 *
 * Why off: the canonical origin is https://www.devjobs.site, but the `www` DNS record does not
 * exist yet. With the redirect on in that state, every request to devjobs.site would be sent to a
 * host that does not resolve, taking the whole site down. Turn it on only after www resolves and
 * serves this Worker (docs/SEO-AUTOPILOT.md, "Cloudflare settings").
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function canonicalHostRedirects(env = process.env) {
  if (env.CANONICAL_HOST_REDIRECT !== '1') return [];
  return [
    {
      source: '/:path*',
      has: [{ type: 'host', value: 'devjobs.site' }],
      destination: 'https://www.devjobs.site/:path*',
      permanent: true,
    },
  ];
}

/**
 * Query parameters that change what the jobs directory shows: every key `filtersToParams`
 * (src/shared/jobs.ts) writes, plus `page`. tests/jobs.test.ts fails if a filter is added there
 * and is missing here.
 */
export const JOBS_QUERY_KEYS = [
  'q',
  'location',
  'experience',
  'type',
  'days',
  'salary',
  'source',
  'sort',
  'skill',
  'role',
  'country',
  'region',
  'strict',
  'tz',
  'tz_only',
  'page',
];

/**
 * /jobs with no filters is a prerendered page served from the cache; /jobs with any directory
 * parameter is rewritten to /jobs/search, which renders on demand. On Cloudflare's free Workers
 * plan a request gets 10 ms of CPU: a cache hit fits, a server render of the directory (about
 * 40 ms warm, several hundred on a cold isolate) does not. The header's "Jobs" link prefetches
 * /jobs on every page view, so keeping it static removes one server render per page view.
 * Unknown parameters (utm_*, fbclid) stay on the cached page, which ignores them.
 */
export function jobsSearchRewrites() {
  return JOBS_QUERY_KEYS.map((key) => ({
    source: '/jobs',
    has: [{ type: 'query', key }],
    destination: '/jobs/search',
  }));
}

const config = {
  poweredByHeader: false,
  htmlLimitedBots,
  // Job detail chunks are read from disk at runtime on Node hosts (Vercel, Railway, `next start`).
  // On Cloudflare they are served from Worker-only static assets instead (see src/shared/catalog.ts).
  outputFileTracingIncludes: {
    // Closed-listing shards keep an old job URL resolving to its "role has closed" page.
    '/jobs/[slug]': ['./src/generated/job-details/**', './src/generated/closed-jobs/**'],
    '/feed.xml': ['./src/generated/job-details/**'],
    '/feeds/[...path]': ['./src/generated/job-details/**'],
    '/api/jobs': ['./src/generated/job-details/**'],
  },
  reactStrictMode: true,
  async rewrites() {
    // beforeFiles: checked before the /jobs page itself would match.
    return { beforeFiles: jobsSearchRewrites(), afterFiles: [], fallback: [] };
  },
  async redirects() {
    return [
      ...canonicalHostRedirects(),
      // Preserve shared searches created by the former homepage explorer.
      ...['q', 'location', 'experience', 'type', 'days', 'salary', 'source', 'sort'].map((key) => ({
        source: '/',
        has: [{ type: 'query', key }],
        destination: '/jobs',
        permanent: true,
      })),
    ];
  },
  async headers() {
    return [
      { source: '/(.*)', headers: securityHeaders },
      // Machine-readable JSON is for programs, never search results.
      { source: '/api/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] },
      { source: '/matches/jobs.json', headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] },
    ];
  },
};

export default config;
