import { XML_HEADERS, findSitemap, sitemapXml, sitemaps } from '@/shared/hub-sitemap';

export const revalidate = 3600;
export const dynamicParams = false;
export function generateStaticParams() {
  return sitemaps().map((sitemap) => ({ file: `${sitemap.name}.xml` }));
}
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const sitemap = findSitemap((await params).file);
  if (!sitemap) return new Response('Not found', { status: 404 });
  return new Response(sitemapXml(sitemap), { headers: XML_HEADERS });
}
