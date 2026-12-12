import { pageMetadata } from '@/lib/metadata';
import { getActiveJobs, toSummary } from '@/shared/catalog';
import { FAQS, collectionSchema, serializeJsonLd, siteSchema } from '@/shared/seo';
import { JOBS_PER_PAGE } from '@/shared/pagination';
import { Hero, HowItWorks, SourcesTable } from '@/components/home/HomeSections';
import { JobList } from '@/components/jobs/JobRow';
import { catalogFacts, categoryLinks, countMatching, sourceCounts } from '@/components/jobs/stats';
import { currentTime, formatCount } from '@/components/jobs/format';
import { Section, SectionAction } from '@/components/ui/Section';
import { LinkGrid } from '@/components/ui/LinkGrid';
import { Faq } from '@/components/ui/Faq';
import { EmptyState } from '@/components/ui/EmptyState';
import { ButtonLink } from '@/components/ui/Button';
import styles from '@/components/home/Home.module.css';

export const revalidate = 3600;
export const metadata = pageMetadata({
  title: 'Remote developer jobs — Find your next role',
  path: '/',
});

export default function Home() {
  const now = currentTime();
  const jobs = getActiveJobs().map(toSummary);
  const visibleJobs = jobs.slice(0, JOBS_PER_PAGE);
  const facts = catalogFacts(jobs);
  const quickFacets = [
    {
      href: '/jobs?salary=1',
      label: 'Salary disclosed',
      count: facts.withSalary,
    },
    {
      href: '/jobs?days=1',
      label: 'Posted or updated today',
      count: countMatching(jobs, { days: '1' }, now),
    },
    {
      href: '/jobs?experience=junior',
      label: 'Junior and entry level',
      count: countMatching(jobs, { experience: 'junior' }),
    },
    {
      href: '/jobs?type=CONTRACTOR',
      label: 'Contract and freelance',
      count: countMatching(jobs, { employmentType: 'CONTRACTOR' }),
    },
  ];
  return (
    <div className="container">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd([
            siteSchema,
            collectionSchema('Remote developer jobs', '/', visibleJobs),
          ]),
        }}
      />
      <Hero facts={facts} now={now} />

      <Section
        id="latest"
        kicker={`${visibleJobs.length} of ${formatCount(facts.total)}`}
        title="Latest listings"
        action={
          <SectionAction href="/jobs">Browse all {formatCount(facts.total)} jobs</SectionAction>
        }
      >
        {visibleJobs.length ? (
          <>
            <JobList jobs={visibleJobs} now={now} label="Latest listings" />
            <div className={styles.listFooter}>
              <p className={styles.listFooterNote}>
                Newest first. Dates are the source’s publication date, or its last update when no
                publication date was given.
              </p>
              <ButtonLink href="/jobs" prefetch={false} variant="secondary">
                Search and filter all jobs
              </ButtonLink>
            </div>
          </>
        ) : (
          <EmptyState
            title="No active listings right now"
            level={3}
            actions={
              <ButtonLink href="/about" variant="secondary">
                See where listings come from
              </ButtonLink>
            }
          >
            The index is between refreshes. Check back after the next scheduled update.
          </EmptyState>
        )}
        <div className={styles.quickFacets}>
          <h3 className={styles.subhead}>Shortcuts</h3>
          <LinkGrid items={quickFacets} minColumn="14rem" />
        </div>
      </Section>

      <Section
        id="specialties"
        title="Browse by specialty"
        description="Counts are active listings whose title, tags or summary mention the specialty."
      >
        <LinkGrid items={categoryLinks(jobs)} />
      </Section>

      <Section id="how" title="How it works" split>
        <HowItWorks sources={facts.sources} />
      </Section>

      <Section
        id="sources"
        title="Where the listings come from"
        split
        description="Public feeds and APIs from established job boards. Every listing names its source and links to the original."
        action={<SectionAction href="/about">About our sources</SectionAction>}
      >
        <SourcesTable counts={sourceCounts(jobs)} total={facts.total} />
      </Section>

      <Section id="faq" title="Questions" split data-faq-section="">
        <Faq items={FAQS.map((faq) => ({ question: faq.question, answer: faq.answer }))} />
      </Section>
    </div>
  );
}
