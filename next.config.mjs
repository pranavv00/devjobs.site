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

const config = {
  poweredByHeader: false,
  // Job detail chunks are read from disk at runtime on Node hosts (Vercel, Railway, `next start`).
  // On Cloudflare they are served from Worker-only static assets instead (see src/shared/catalog.ts).
  outputFileTracingIncludes: {
    '/jobs/[slug]': ['./src/generated/job-details/**'],
    '/feed.xml': ['./src/generated/job-details/**'],
  },
  reactStrictMode: true,
  async redirects() {
    // Preserve shared searches created by the former homepage explorer.
    return ['q', 'location', 'experience', 'type', 'days', 'salary', 'source', 'sort'].map(
      (key) => ({
        source: '/',
        has: [{ type: 'query', key }],
        destination: '/jobs',
        permanent: true,
      }),
    );
  },
  async headers() {
    return [{ source: '/(.*)', headers: securityHeaders }];
  },
};

export default config;
