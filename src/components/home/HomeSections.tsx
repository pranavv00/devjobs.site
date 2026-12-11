import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { JobStats } from '@/shared/stats';
import { RunningHead } from '@/components/ui/PageHeader';
import { StatGrid, type StatItem } from '@/components/ui/StatGrid';
import { DataTable } from '@/components/ui/DataTable';
import { LinkGrid } from '@/components/ui/LinkGrid';
import { QuickSearch } from '@/components/jobs/QuickSearch';
import { formatCount, relativeAge, sourceLabel, sourceUrl } from '@/components/jobs/format';
import styles from './Home.module.css';

export interface HomeFacts {
  total: number;
  sources: number;
  newest: string;
}

/**
 * Search-first hero, kept short so the selected jobs start on the first screen: the headline on
 * the left, what this is and the search on the right (stacked on small screens).
 */
export function Hero({ facts, now }: { facts: HomeFacts; now: number }) {
  const newest = relativeAge(facts.newest, now);
  return (
    <section className={styles.hero} aria-labelledby="home-heading">
      <RunningHead
        label="Remote developer job index"
        meta={newest ? `Newest listing ${newest}` : undefined}
      />
      <div className={styles.heroGrid}>
        <h1 id="home-heading" className={styles.title}>
          Remote developer jobs, <span className={styles.titleQuiet}>with the facts up front.</span>
        </h1>
        <div className={styles.heroSide}>
          <p className={styles.lede}>
            <strong>{formatCount(facts.total)}</strong> open listings from{' '}
            <strong>{facts.sources}</strong> job boards, refreshed twice a day. Each says where you
            can work from, the pay when stated, how recent it is and its source.
          </p>
          <QuickSearch id="hero-search" track="home" />
        </div>
      </div>
    </section>
  );
}

export interface BrowseSection {
  title: string;
  links: { href: string; label: string; count?: number }[];
  more?: { href: string; label: string };
}

/**
 * Browse entry points driven by data: one column per axis (skill, role, place…), each a ruled
 * list of links with live counts and an optional "more" link. The caller decides where links
 * go (filters today, landing pages later); counts must equal what each link shows.
 */
export function BrowseSections({ sections }: { sections: BrowseSection[] }) {
  return (
    <div className={styles.browse} data-browse-sections="">
      {sections.map((section) => (
        <section key={section.title} className={styles.browseColumn} aria-label={section.title}>
          <h3 className={styles.subhead}>{section.title}</h3>
          <LinkGrid items={section.links} minColumn="100%" />
          {section.more && (
            <Link href={section.more.href} prefetch={false} className={styles.browseMore}>
              {section.more.label}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          )}
        </section>
      ))}
    </div>
  );
}

const usd = (value: number) =>
  value >= 1000 ? `$${Math.round(value / 1000)}k` : `$${formatCount(value)}`;
const percent = (share: number) => `${Math.round(share * 100)}%`;

/** Market figures from `jobStats`, each with its sample size. Figures too thin to trust are left out. */
export function marketStats(stats: JobStats): StatItem[] {
  const items: StatItem[] = [
    {
      value: formatCount(stats.count),
      label: 'Open listings',
      note: `${formatCount(stats.new7d)} posted or updated this week`,
    },
    {
      value: percent(stats.salary.disclosed.share),
      label: 'State a salary',
      note: `${formatCount(stats.salary.disclosed.n)} of ${formatCount(stats.count)}`,
    },
  ];
  const pay = stats.salary.annualUsd;
  if (pay)
    items.push({
      value: usd(pay.median),
      label: 'Median annual USD pay',
      note: `Middle half ${usd(pay.p25)}–${usd(pay.p75)} · n = ${formatCount(pay.n)}`,
    });
  items.push({
    value: formatCount(stats.worldwide),
    label: 'Open worldwide',
    note: `${formatCount(stats.unknownLocation)} do not say where`,
  });
  return items;
}

export function MarketNumbers({ stats }: { stats: JobStats }) {
  const pay = stats.salary.annualUsd;
  return (
    <>
      <StatGrid items={marketStats(stats)} />
      <p className={styles.method}>
        Computed from every open listing at the last refresh.
        {pay
          ? ` Pay uses only ranges the source states in US dollars per year (midpoint of each range; ${formatCount(pay.n)} listings). Other currencies are never converted and nothing is estimated.`
          : ' Too few listings state annual US dollar pay to give a fair median.'}
      </p>
    </>
  );
}

const RULES: { title: string; text: ReactNode }[] = [
  {
    title: 'Unknown stays unknown',
    text: 'If a listing does not state a salary, you see “Not disclosed”. If it only says “Remote”, we do not assume worldwide.',
  },
  {
    title: 'Nothing is rewritten',
    text: 'Titles and descriptions are shown as the job board published them. We add structure, not claims.',
  },
  {
    title: 'Every listing names its source',
    text: 'You apply on the original board. Where the same opening appears twice, we show one copy and say where else it is listed.',
  },
  {
    title: 'Numbers come with their sample',
    text: 'Every count is computed from the index at render time; pay figures say how many listings they rest on.',
  },
];

/** How the index works and what "honest" means here: plain statements, no marketing. */
export function HowItWorks({ sources }: { sources: number }) {
  const steps: { title: string; text: ReactNode }[] = [
    {
      title: 'Collected twice a day',
      text: `Public feeds and APIs of ${sources} job boards. Listings leave the index 30 days after they were posted or last updated, or when the source marks them expired.`,
    },
    {
      title: 'Read, not rewritten',
      text: 'We read each listing for its skills, role, seniority and the countries it names, so you can filter on them. The listing itself is shown as received.',
    },
    {
      title: 'Apply at the source',
      text: 'Save jobs and track your applications in this browser, without an account. Applications happen on the original job board.',
    },
  ];
  return (
    <div className={styles.how}>
      <ol role="list" className={styles.steps}>
        {steps.map((step, index) => (
          <li key={step.title} className={styles.step}>
            <span className={styles.stepNumber} aria-hidden="true">
              {String(index + 1).padStart(2, '0')}
            </span>
            <h3 className={styles.stepTitle}>{step.title}</h3>
            <p className={styles.stepText}>{step.text}</p>
          </li>
        ))}
      </ol>
      <h3 className={styles.subhead}>What “honest” means here</h3>
      <dl className={styles.rules}>
        {RULES.map((rule) => (
          <div key={rule.title} className={styles.rule}>
            <dt>{rule.title}</dt>
            <dd>{rule.text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function SourcesTable({
  counts,
  total,
  caption = 'Active listings by source',
}: {
  counts: { name: string; count: number }[];
  total: number;
  caption?: string;
}) {
  return (
    <DataTable
      caption={caption}
      captionHidden
      rowKey={(row) => row.name}
      rows={counts}
      columns={[
        {
          key: 'source',
          header: 'Source',
          cell: (row) => {
            const url = sourceUrl(row.name);
            return url ? (
              <a href={url} target="_blank" rel="noopener noreferrer" className={styles.sourceLink}>
                {sourceLabel(row.name)}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              sourceLabel(row.name)
            );
          },
        },
        {
          key: 'count',
          header: 'Active listings',
          numeric: true,
          cell: (row) => formatCount(row.count),
        },
        {
          key: 'share',
          header: 'Share',
          numeric: true,
          cell: (row) => {
            const share = total ? (row.count / total) * 100 : 0;
            return share < 1 ? '<1%' : `${Math.round(share)}%`;
          },
        },
      ]}
    />
  );
}
