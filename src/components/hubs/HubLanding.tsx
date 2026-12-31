import Link from 'next/link';
import { toSummary } from '@/shared/catalog';
import { pageStats } from '@/shared/hub-copy';
import {
  advertisesFeed,
  directAnswer,
  factRows,
  feedPath,
  hubRegistry,
  methodNote,
  pageDescription,
  pageNames,
  pagePay,
  pageQuestions,
  pageSearchHref,
  placeName,
  relatedGroups,
  searchHref,
  shownJobs,
  type HubPage,
} from '@/shared/hubs';
import { count, longDate, shortDate, usdK } from '@/shared/hub-format';
import { LANDING_LIST_SIZE, LIST_MAX_PER_COMPANY } from '@/shared/hub-config';
import { JobList } from '@/components/jobs/JobRow';
import { currentTime } from '@/components/jobs/format';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatGrid } from '@/components/ui/StatGrid';
import { Section, SectionAction } from '@/components/ui/Section';
import { Faq } from '@/components/ui/Faq';
import {
  FactsTable,
  FeedLink,
  HeaderLinks,
  JsonLd,
  MethodNote,
  MoreLink,
  Refreshed,
  RelatedLinks,
} from './HubParts';
import { hubSchema } from './hub-meta';

const WORLDWIDE_SHOWN = 10;
const KIND_LABEL: Record<string, string> = {
  skill: 'Remote jobs · Skill',
  role: 'Remote jobs · Role',
  level: 'Remote jobs · Seniority',
  type: 'Remote jobs · Employment type',
  country: 'Remote jobs · Country',
  region: 'Remote jobs · Region',
  worldwide: 'Remote jobs · Open worldwide',
};

/** A single-facet landing page or a combination page. */
export function HubLanding({ page }: { page: HubPage }) {
  const now = currentTime();
  const { snapshotAt } = hubRegistry();
  const names = pageNames(page);
  const pay = pagePay(page);
  const answer = directAnswer(page);
  const search = pageSearchHref(page);
  const shown = shownJobs(page.jobs);
  const worldwide = page.worldwideJobs ?? [];
  // The tile describes the counted listings only. (Same source as the facts row; page.lastmod also covers the worldwide group,
  // which on place pages made this tile disagree with the facts table.)
  const newest = pageStats(page).newestPostedAt ?? null;
  const place = page.facets.find((facet) => facet.kind === 'country' || facet.kind === 'region');
  const groups = relatedGroups(page);
  const questions = pageQuestions(page);
  const label =
    page.kind === 'combo' ? 'Remote jobs · Combination' : KIND_LABEL[page.facets[0].kind];
  return (
    <div className="container" data-hub-page={page.kind}>
      <JsonLd
        data={hubSchema({
          name: names.h1,
          description: pageDescription(page),
          path: page.path,
          dateModified: page.lastmod,
          breadcrumbs: names.breadcrumbs,
        })}
      />
      <PageHeader
        breadcrumbs={names.breadcrumbs}
        label={label}
        meta={<Refreshed at={snapshotAt} />}
        title={names.h1}
        lede={<span data-direct-answer="">{answer}</span>}
      >
        {/* advertisesFeed, not hasFeed: no link to a feed that has no items (hub-registry.ts). */}
        {advertisesFeed(page) && (
          <HeaderLinks>
            <FeedLink href={feedPath(page)} label={names.h1} />
          </HeaderLinks>
        )}
        <StatGrid
          compact
          items={[
            { value: count(page.count), label: 'Open roles' },
            { value: count(page.companies), label: 'Companies hiring' },
            pay.annualUsd
              ? {
                  value: usdK(pay.annualUsd.median),
                  label: 'Median annual pay (USD)',
                  note: `n = ${count(pay.annualUsd.n)}`,
                }
              : {
                  value: '—',
                  label: 'Median annual pay (USD)',
                  note:
                    pay.disclosed.n === 0
                      ? 'No listing states pay'
                      : `Too few annual USD ranges (${count(pay.disclosed.n)} state any pay)`,
                },
            ...(newest
              ? [
                  {
                    value: shortDate(newest),
                    label: 'Newest listing',
                    note: 'Posted or updated',
                  },
                ]
              : []),
          ]}
        />
      </PageHeader>

      <Section
        id="listings"
        kicker={
          page.count > shown.length
            ? `${shown.length} of ${count(page.count)}`
            : `${count(page.count)} listings`
        }
        title={place ? `Listings naming ${placeName(place)}` : 'Open roles'}
        description={`Newest first, with stronger listings first within a day; at most ${LIST_MAX_PER_COMPANY} per company.`}
        action={
          page.count > shown.length ? (
            <SectionAction href={search}>Search all {count(page.count)}</SectionAction>
          ) : undefined
        }
      >
        <JobList jobs={shown.map(toSummary)} now={now} label={names.h1} />
        {page.count > LANDING_LIST_SIZE && (
          <MoreLink
            href={search}
            note="The directory has every listing with filters for salary, seniority, source and date. Search results are not indexed."
          >
            Filter all {count(page.count)} in the directory
          </MoreLink>
        )}
      </Section>

      {place && worldwide.length > 0 && (
        <Section
          id="worldwide"
          kicker={`${Math.min(worldwide.length, WORLDWIDE_SHOWN)} of ${count(worldwide.length)} · not included in the ${count(page.count)}`}
          title="Also open worldwide"
          description={`These listings do not name ${placeName(place)} but say they accept applicants from anywhere. Check time zones and work authorisation in each.`}
          action={
            worldwide.length > WORLDWIDE_SHOWN ? (
              <SectionAction
                href={
                  page.kind === 'combo' ? searchHref([page.facets[0]]) : '/remote-jobs/worldwide'
                }
              >
                {page.kind === 'combo' ? 'Search all' : 'All worldwide jobs'}
              </SectionAction>
            ) : undefined
          }
        >
          <JobList
            jobs={worldwide.slice(0, WORLDWIDE_SHOWN).map(toSummary)}
            now={now}
            label="Also open worldwide"
          />
        </Section>
      )}

      <Section
        id="facts"
        title="Facts"
        description={`Computed from the ${count(page.count)} listings on ${longDate(snapshotAt)}. Each figure names its sample.`}
      >
        <FactsTable caption={`${names.h1}: key figures`} rows={factRows(page)} />
      </Section>

      {groups.length > 0 && (
        <Section id="related" title="Related pages">
          <RelatedLinks groups={groups} />
        </Section>
      )}

      <Section id="questions" title="Questions" split data-faq-section="">
        <Faq items={questions} />
      </Section>

      <Section id="method" title="How these numbers are calculated" split>
        <MethodNote>
          <p>{methodNote(page)}</p>
          <p>
            Full method and market-wide figures: <Link href="/insights#method">Insights</Link>.
          </p>
        </MethodNote>
      </Section>
    </div>
  );
}
