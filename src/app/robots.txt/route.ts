import { robotsTxt } from '@/shared/seo';

/**
 * robots.txt as a route handler: Next's `robots.ts` metadata file cannot emit custom directives
 * such as `Content-Signal`. The text is built by `robotsTxt()` in src/shared/seo.ts from one list
 * of welcome crawlers, and prerendered at build time.
 */
export const dynamic = 'force-static';

export function GET() {
  return new Response(robotsTxt(), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
