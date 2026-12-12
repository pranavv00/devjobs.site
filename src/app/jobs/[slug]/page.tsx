import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { notFound, permanentRedirect } from 'next/navigation';
import { findJob, getActiveJobs, loadJob, toSummary } from '@/shared/catalog';
import { breadcrumbSchema, jobSchema, serializeJsonLd } from '@/shared/seo';
import { relatedJobs } from '@/shared/related-jobs';
import { JobDetail } from '@/components/jobs/JobDetail';
import { JobList } from '@/components/jobs/JobRow';
import { currentTime } from '@/components/jobs/format';
import { Section, SectionAction } from '@/components/ui/Section';
export const revalidate = 3600;
type Props = { params: Promise<{ slug: string }> };
// Allow canonical details and old ID/title aliases to resolve on demand.
export const dynamicParams = true;
export function generateStaticParams() {
  return getActiveJobs()
    .slice(0, 24)
    .map((job) => ({ slug: job.slug }));
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params,
    job = findJob(slug);
  if (!job) notFound();
  if (slug !== job.slug) permanentRedirect(`/jobs/${job.slug}`);
  const title = `${job.title} at ${job.company}`;
  const description =
    `${title}. ${job.salary ? `Salary: ${job.salary}. ` : ''}${job.excerpt}`.slice(0, 160);
  return pageMetadata({
    title,
    description,
    path: `/jobs/${job.slug}`,
    type: 'article',
    noindex: job.archived,
  });
}
export default async function JobPage({ params }: Props) {
  const { slug } = await params,
    listing = findJob(slug);
  if (!listing) notFound();
  if (slug !== listing.slug) permanentRedirect(`/jobs/${listing.slug}`);
  const job = await loadJob(listing);
  const now = currentTime();
  const related = relatedJobs(job, getActiveJobs().map(toSummary));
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
      <JobDetail job={job} summary={toSummary(job)} now={now} />
      <Section
        id="related-jobs"
        title={related.length ? 'Similar roles' : 'Keep exploring'}
        description={
          related.length
            ? 'Matched on shared skills and role keywords. Check each employer’s location requirements.'
            : 'No close matches right now. The full directory is one click away.'
        }
        action={<SectionAction href="/jobs">Browse all jobs</SectionAction>}
      >
        {related.length > 0 && <JobList jobs={related} now={now} label="Similar roles" />}
      </Section>
    </div>
  );
}
