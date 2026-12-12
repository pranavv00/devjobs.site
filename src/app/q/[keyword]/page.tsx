import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { notFound } from 'next/navigation';
import { getActiveJobs, toSummary } from '@/shared/catalog';
import { DEFAULT_FILTERS, filterJobs } from '@/shared/jobs';
import { CATEGORIES, breadcrumbSchema, collectionSchema, serializeJsonLd } from '@/shared/seo';
import { JobList } from '@/components/jobs/JobRow';
import { categoryLinks, newestDate } from '@/components/jobs/stats';
import { currentTime, formatCount, relativeAge } from '@/components/jobs/format';
import { categoryGuide } from '@/components/content/category-guide';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatGrid } from '@/components/ui/StatGrid';
import { Section, SectionAction } from '@/components/ui/Section';
import { LinkGrid } from '@/components/ui/LinkGrid';
import { Faq } from '@/components/ui/Faq';
import { EmptyState } from '@/components/ui/EmptyState';
import { ButtonLink } from '@/components/ui/Button';
import styles from './category.module.css';

export const revalidate = 3600;
export const dynamicParams = false;
const SHOWN = 24;
export function generateStaticParams() {
  return CATEGORIES.map((c) => ({ keyword: c.slug }));
}
function getCategory(keyword: string) {
  return CATEGORIES.find((c) => c.slug === keyword);
}
type Props = { params: Promise<{ keyword: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const category = getCategory((await params).keyword);
  if (!category) return { title: 'Category not found', robots: { index: false } };
  const jobs = filterJobs(getActiveJobs().map(toSummary), {
    ...DEFAULT_FILTERS,
    query: category.query,
  });
  return pageMetadata({
    title: category.title,
    description: category.description,
    path: `/q/${category.slug}`,
    noindex: !jobs.length,
  });
}
export default async function CategoryPage({ params }: Props) {
  const category = getCategory((await params).keyword);
  if (!category) notFound();
  const now = currentTime();
  const all = getActiveJobs().map(toSummary);
  const jobs = filterJobs(all, { ...DEFAULT_FILTERS, query: category.query });
  const withSalary = jobs.filter((job) => job.salary).length;
  const newest = relativeAge(newestDate(jobs), now);
  const directoryHref = `/jobs?q=${encodeURIComponent(category.query)}`;
  const guide = categoryGuide(category.slug);
  return (
    <div className="container">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd([
            collectionSchema(category.title, `/q/${category.slug}`, jobs),
            breadcrumbSchema([
              { name: 'Remote jobs', path: '/jobs' },
              { name: category.title, path: `/q/${category.slug}` },
            ]),
          ]),
        }}
      />
      <PageHeader
        breadcrumbs={[{ name: 'Jobs', href: '/jobs' }, { name: category.title }]}
        label="Specialty"
        title={category.title}
        lede={category.description}
      >
        <StatGrid
          compact
          items={[
            { value: formatCount(jobs.length), label: 'Active listings' },
            {
              value: formatCount(withSalary),
              label: 'With a disclosed salary',
              note: jobs.length ? `${Math.round((withSalary / jobs.length) * 100)}%` : undefined,
            },
            ...(newest ? [{ value: newest, label: 'Newest listing' }] : []),
          ]}
        />
      </PageHeader>

      <Section
        id="listings"
        kicker={jobs.length > SHOWN ? `Newest ${SHOWN} of ${formatCount(jobs.length)}` : undefined}
        title="Latest listings"
        description="Matched on the title, tags and summary. Location eligibility varies by employer."
        action={
          jobs.length ? (
            <SectionAction href={directoryHref}>
              Filter all {formatCount(jobs.length)} in the directory
            </SectionAction>
          ) : undefined
        }
      >
        {jobs.length ? (
          <>
            <JobList jobs={jobs.slice(0, SHOWN)} now={now} label={category.title} />
            {jobs.length > SHOWN && (
              <div className={styles.more}>
                <ButtonLink href={directoryHref} prefetch={false} variant="secondary">
                  See all {formatCount(jobs.length)} {category.title.replace(/^Remote /, '')}
                </ButtonLink>
              </div>
            )}
          </>
        ) : (
          <EmptyState
            level={3}
            title="No active listings in this specialty"
            actions={
              <ButtonLink href="/jobs" variant="secondary">
                Browse all jobs
              </ButtonLink>
            }
          >
            Check again after the next refresh, or browse another specialty below.
          </EmptyState>
        )}
      </Section>

      {guide.length > 0 && (
        <Section id="guide" title="Before you apply" split data-faq-section="">
          <Faq items={guide} />
        </Section>
      )}

      <Section id="specialties" title="Other specialties">
        <LinkGrid
          items={categoryLinks(all).filter((item) => item.href !== `/q/${category.slug}`)}
        />
      </Section>
    </div>
  );
}
