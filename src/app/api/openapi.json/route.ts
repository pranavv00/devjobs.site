import { openApiDocument } from '../openapi-document';

/** OpenAPI 3.1 description of /api/jobs for programs and AI agents. Prerendered at build time. */
export const dynamic = 'force-static';

export function GET() {
  return Response.json(openApiDocument(), {
    headers: {
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
      'X-Robots-Tag': 'noindex',
    },
  });
}
