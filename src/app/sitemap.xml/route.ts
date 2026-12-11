import { XML_HEADERS, sitemapIndexXml } from '@/shared/hub-sitemap';

// Sitemap index (one level): /sitemaps/pages.xml, /sitemaps/companies.xml, /sitemaps/jobs-N.xml.
export const revalidate = 3600;
export function GET() {
  return new Response(sitemapIndexXml(), { headers: XML_HEADERS });
}
