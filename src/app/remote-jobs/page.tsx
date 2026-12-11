import Link from 'next/link';
import { toSummary } from '@/shared/catalog';
import { hubRegistry, pageNames, shownJobs, type HubPage } from '@/shared/hubs';
import { marketStats } from '@/shared/hub-insights';
import { count, longDate, monthYear, percent, shortDate, usdK } from '@/shared/hub-format';
import { INDEX_MIN_JOBS } from '@/shared/hub-config';
import { pageMetadata } from '@/lib/metadata';
import { JobList } from '@/components/jobs/JobRow';
import { currentTime } from '@/components/jobs/format';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatGrid } from '@/components/ui/StatGrid';
import { Section, SectionAction } from '@/components/ui/Section';
import { LinkGrid } from '@/components/ui/LinkGrid';
import { Faq } from '@/components/ui/Faq';
import { JsonLd, MethodNote, Refreshed } from '@/components/hubs/HubParts';
import { hubSchema, withFeed } from '@/components/hubs/hub-meta';

export const revalidate = 3600;

function browseCopy() {
  const registry = hubRegistry();
  const stats = marketStats();
  const families = (kinds: string[]) =>
    registry.landings.filter((page) => kinds.includes(page.facets[0].kind));
  const indexed = (kinds: string[]) => families(kinds).filter((page) => page.indexable).length;
  const date = longDate(registry.snapshotAt);
  const pay = stats.salary.annualUsd;
  const title = `Remote Developer Jobs by Skill, Role and Place (${monthYear(registry.snapshotAt)})`;
  const answer = `There are ${count(stats.count)} remote developer jobs open as of ${date}, from ${count(registry.companies.length)} companies. ${percent(stats.salary.disclosed.share)} state their pay${pay ? `; the median is ${usdK(pay.median)} a year (${count(pay.n)} postings with annual USD pay)` : ''}. Browse them by ${indexed(['skill'])} skills, ${indexed(['role'])} roles, seniority, employment type and ${indexed(['country', 'region'])} places.`;
  const description = `${count(stats.count)} remote developer jobs from ${count(registry.companies.length)} companies as of ${shortDate(registry.snapshotAt)}, by skill, role, seniority and place.`;
  return { registry, stats, families, date, title, answer, description };
}

export function generateMetadata() {
  const { title, description } = browseCopy();
  return withFeed(pageMetadata({ title, description, path: '/remote-jobs' }));
}

const items = (pages: HubPage[]) =>
  pages.map((page) => ({ href: page.path, label: pageNames(page).short, count: page.count }));

export default function BrowsePage() {
  const now = currentTime();
  const { registry, stats, families, answer, description } = browseCopy();
  const skills = families(['skill']);
  const roles = families(['role']);
  const levels = families(['level', 'type', 'worldwide']);
  const places = families(['country', 'region']).filter((page) => page.indexable);
  const crumbs = [{ name: 'Home', href: '/' }, { name: 'Remote jobs' }];
  const newest = shownJobs(registry.jobs, 12, 1);
  return (
    <div className="container" data-hub-page="browse">
      <JsonLd
        data={hubSchema({
          name: 'Remote developer jobs by skill, role and place',
          description,
          path: '/remote-jobs',
          dateModified: registry.newest,
          breadcrumbs: crumbs,
        })}
      />
      <PageHeader
        breadcrumbs={crumbs}
        label="Browse"
        meta={<Refreshed at={registry.snapshotAt} />}
        title="Remote developer jobs by skill, role and place"
        lede={<span data-direct-answer="">{answer}</span>}
      >
        <StatGrid
          compact
          items={[
            { value: count(stats.count), label: 'Live developer listings' },
            {
              value: count(stats.salary.disclosed.n),
              label: 'State their pay',
              note: percent(stats.salary.disclosed.share),
            },
            { value: count(stats.worldwide), label: 'Open worldwide' },
            ...(registry.newest
              ? [{ value: shortDate(registry.newest), label: 'Newest listing' }]
              : []),
          ]}
        />
      </PageHeader>

      <Section
        id="skills"
        title="By skill"
        description={`Listings that ask for the technology. Pages with fewer than ${INDEX_MIN_JOBS} listings are kept for visitors but not submitted to search engines.`}
      >
        <LinkGrid items={items(skills)} minColumn="13rem" />
      </Section>
      <Section id="roles" title="By role">
        <LinkGrid items={items(roles)} minColumn="15rem" />
      </Section>
      <Section id="levels" title="By seniority and employment type">
        <LinkGrid items={items(levels)} minColumn="15rem" />
      </Section>
      <Section
        id="places"
        title="By place"
        description="A listing counts for a country only when it names that country. Listings open worldwide have their own page and are never added to a country’s count."
      >
        <LinkGrid items={items(places)} minColumn="13rem" />
      </Section>
      <Section
        id="newest"
        title="Newest listings"
        kicker="One per company"
        action={<SectionAction href="/jobs">Search all {count(stats.count)}</SectionAction>}
      >
        <JobList jobs={newest.map(toSummary)} now={now} label="Newest listings" />
      </Section>
      <Section id="more" title="Companies, salaries and market data">
        <LinkGrid
          minColumn="15rem"
          items={[
            {
              href: '/companies',
              label: 'Companies hiring',
              count: registry.companies.length,
              countLabel: 'companies',
            },
            {
              href: '/salaries',
              label: 'Salaries by skill and role',
              count: registry.salaries.length,
              countLabel: 'pages',
            },
            { href: '/insights', label: 'Remote developer job market' },
          ]}
        />
      </Section>
      <Section id="questions" title="Questions" split data-faq-section="">
        <Faq
          items={[
            {
              question: 'What counts as a remote developer job here?',
              answer: `A live listing from one of the public job boards we read, classified as a software engineering, data or infrastructure role. Sales, support and other non-engineering roles stay in the full directory but are not counted on these pages. Cross-posted duplicates are merged.`,
            },
            {
              question: 'Why do country counts look smaller than elsewhere?',
              answer: `A listing counts for a country only when it names that country. ${count(stats.worldwide)} listings say they are open worldwide; they are shown separately on each country page and never added to its number.`,
            },
          ]}
        />
      </Section>
      <Section id="method" title="How these numbers are calculated" split>
        <MethodNote>
          <p>
            Every count is computed from the listings on {longDate(registry.snapshotAt)}; the index
            refreshes twice a day and drops listings 30 days after their posting date. See{' '}
            <Link href="/insights#method">the method</Link> for details.
          </p>
        </MethodNote>
      </Section>
    </div>
  );
}
