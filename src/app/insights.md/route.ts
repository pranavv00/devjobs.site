import { insightsMarkdown } from '@/shared/hub-llms';
import { absoluteUrl } from '@/shared/seo';

export const revalidate = 3600;

export function GET() {
  return new Response(insightsMarkdown(), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600',
      Link: `<${absoluteUrl('/insights')}>; rel="canonical"`,
    },
  });
}
