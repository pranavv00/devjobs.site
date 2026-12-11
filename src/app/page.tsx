import { pageMetadata } from '@/lib/metadata';
import { featuredJobs, getActiveJobs, toSummary } from '@/shared/catalog';
import { jobStats } from '@/shared/stats';
import { FAQS, collectionSchema, serializeJsonLd } from '@/shared/seo';
import { homeBrowseSections, hubRegistry } from '@/shared/hubs';
import {
  BrowseSections,
  Hero,
  HowItWorks,
  MarketNumbers,
  SourcesTable,
} from '@/components/home/HomeSections';
import { JobList } from '@/components/jobs/JobRow';
import { withCompanyLogos } from '@/components/jobs/logos';
import { sourceCounts } from '@/components/jobs/stats';
import { currentTime, formatCount } from '@/components/jobs/format';
import { Section, SectionAction } from '@/components/ui/Section';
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
  const catalog = getActiveJobs();
  const featured = withCompanyLogos(featuredJobs(12).map(toSummary));
  const registry = hubRegistry();
  // "The market right now" says its numbers are from the last refresh: count "this week" and
  // "past 24 hours" from the scraper's snapshot time, not from whenever this page is rendered.
  const stats = jobStats(catalog, { now: Date.parse(registry.snapshotAt) || now });
  // The browse sections count the registry's engineering listings; so must the worldwide note.
  const worldwide = registry.jobs.filter((job) => job.worldwide).length;
  const sources = stats.sources.length;
  return (
    <div className="container">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd([collectionSchema('Remote developer jobs', '/', featured)]),
        }}
      />
      <Hero facts={{ total: stats.count, sources, newest: stats.newestPostedAt ?? '' }} now={now} />

      <Section
        id="featured"
        kicker="Selected this week"
        title="Engineering roles worth a look"
        description="English-language developer roles from the past week, favouring listings that state pay and where you can work from. One per company."
        action={
          <SectionAction href="/jobs">Browse all {formatCount(stats.count)} jobs</SectionAction>
        }
      >
        {featured.length ? (
          <>
            <JobList jobs={featured} now={now} label="Selected engineering roles" />
            <div className={styles.listFooter}>
              <p className={styles.listFooterNote}>
                Dates are the source’s publication date, or its last update when no publication date
                was given.
              </p>
              <ButtonLink href="/jobs" prefetch={false} variant="secondary">
                Search and filter all jobs
              </ButtonLink>
            </div>
          </>
        ) : (
          <EmptyState
            title="No listings to feature right now"
            level={3}
            actions={
              <ButtonLink href="/jobs" variant="secondary">
                Browse all jobs
              </ButtonLink>
            }
          >
            The index is between refreshes, or no recent engineering role qualifies. Every open
            listing is still in the directory.
          </EmptyState>
        )}
      </Section>

      <Section
        id="browse"
        title="Browse the index"
        description={`Counts are open listings. Country counts include only listings that name the country; ${formatCount(worldwide)} more are open worldwide.`}
      >
        <BrowseSections sections={homeBrowseSections()} />
      </Section>

      <Section id="market" title="The market right now">
        <MarketNumbers stats={stats} />
      </Section>

      <Section id="how" title="How the index works" split>
        <HowItWorks sources={sources} />
      </Section>

      <Section
        id="sources"
        title="Where the listings come from"
        split
        description="Public feeds and APIs from established job boards. Every listing names its source and links to the original."
        action={<SectionAction href="/about">About our sources</SectionAction>}
      >
        <SourcesTable counts={sourceCounts(catalog)} total={stats.count} />
      </Section>

      <Section id="faq" title="Questions" split data-faq-section="">
        <Faq items={FAQS.map((faq) => ({ question: faq.question, answer: faq.answer }))} />
      </Section>
    </div>
  );
}
