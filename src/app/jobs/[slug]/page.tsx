import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { notFound, permanentRedirect } from 'next/navigation';
import {
  catalogNow,
  findCompany,
  findJob,
  getActiveJobs,
  loadJob,
  toSummary,
} from '@/shared/catalog';
import { CLOSED_JOBS_DIR, isLiveTombstone, type ClosedShard } from '@/shared/closed-jobs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { prerenderFullCatalog } from '@/shared/hub-config';
import {
  breadcrumbSchema,
  jobPageDescription,
  jobPageTitle,
  jobSchema,
  serializeJsonLd,
} from '@/shared/seo';
import { jobQualifier } from '@/shared/job-qualifiers';
import { isIndexableJobPage } from '@/shared/indexability';
import { companyHref, hubLinksForJob } from '@/shared/hubs';
import { relatedJobs } from '@/shared/related-jobs';
import { JobDetail } from '@/components/jobs/JobDetail';
import { closedJobMetadata, closedJobPage } from '@/components/jobs/ClosedJob';
import { jobHref } from '@/components/jobs/JobRow';
import { companyLogo, withCompanyLogos } from '@/components/jobs/logos';
import { currentTime } from '@/components/jobs/format';
export const revalidate = 3600;
type Props = { params: Promise<{ slug: string }> };
// Allow canonical details and old ID/title aliases to resolve on demand.
export const dynamicParams = true;
export async function generateStaticParams() {
  if (!prerenderFullCatalog())
    return getActiveJobs()
      .slice(0, 24)
      .map(({ slug }) => ({ slug }));
  const slugs = new Set(getActiveJobs({ includeDuplicates: true }).map((job) => job.slug));
  const now = catalogNow();
  for (const file of await readdir(CLOSED_JOBS_DIR)) {
    const shard: ClosedShard = JSON.parse(await readFile(join(CLOSED_JOBS_DIR, file), 'utf8'));
    for (const job of Object.values(shard)) {
      if (isLiveTombstone(job, now)) slugs.add(job.slug);
    }
  }
  return [...slugs].map((slug) => ({ slug }));
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params,
    job = findJob(slug);
  if (!job) return (await closedJobMetadata(slug)) ?? notFound();
  if (slug !== job.slug) permanentRedirect(`/jobs/${job.slug}`);
  // Listing records no longer carry excerpts; the detail chunk is cached for the page body.
  const full = await loadJob(job);
  const qualifier = jobQualifier(job, getActiveJobs());
  return pageMetadata({
    title: jobPageTitle(full, qualifier),
    absoluteTitle: true,
    description: jobPageDescription(full, full.excerpt, qualifier),
    path: `/jobs/${job.slug}`,
    // A duplicate found on a second board consolidates into its primary listing. It is not also
    // marked noindex: noindex plus a canonical elsewhere sends search engines conflicting signals.
    canonicalPath: `/jobs/${job.duplicateOf ?? job.slug}`,
    type: 'article',
    // isIndexableJobPage also keeps sources that forbid republishing (Himalayas, Remotive) out.
    noindex: !job.duplicateOf && !isIndexableJobPage(job),
  });
}
export default async function JobPage({ params }: Props) {
  const { slug } = await params,
    listing = findJob(slug);
  if (!listing) return (await closedJobPage(slug)) ?? notFound();
  if (slug !== listing.slug) permanentRedirect(`/jobs/${listing.slug}`);
  const job = await loadJob(listing);
  const now = currentTime();
  const related = withCompanyLogos(relatedJobs(job, getActiveJobs()).map(toSummary));
  const company = listing.companySlug ? findCompany(listing.companySlug) : undefined;
  const primary = listing.duplicateOf ? findJob(listing.duplicateOf) : undefined;
  const structuredData = [
    breadcrumbSchema([
      { name: 'Home', path: '/' },
      { name: 'Remote jobs', path: '/jobs' },
      { name: job.title, path: `/jobs/${job.slug}` },
    ]),
    jobSchema(job),
  ].filter(Boolean);
  return (
    <div className="container">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />
      <JobDetail
        job={job}
        summary={toSummary(job)}
        now={now}
        companyLogo={companyLogo(listing)}
        companyJobCount={company?.jobs}
        related={related}
        primary={primary && { href: jobHref(primary), source: primary.source }}
        hubLinks={hubLinksForJob(listing)}
        companyHref={companyHref(listing)}
        lastConfirmedOpen={job.lastConfirmedOpen}
      />
    </div>
  );
}
