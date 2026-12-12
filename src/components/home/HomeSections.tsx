import type { ReactNode } from 'react';
import { RunningHead } from '@/components/ui/PageHeader';
import { StatGrid } from '@/components/ui/StatGrid';
import { DataTable } from '@/components/ui/DataTable';
import { QuickSearch } from '@/components/jobs/QuickSearch';
import { formatCount, relativeAge, sourceLabel, sourceUrl } from '@/components/jobs/format';
import styles from './Home.module.css';

export interface HomeFacts {
  total: number;
  sources: number;
  withSalary: number;
  newest: string;
}

/** Search-first hero: what this is in one sentence, the search, and live facts from the index. */
export function Hero({ facts, now }: { facts: HomeFacts; now: number }) {
  const share = facts.total ? Math.round((facts.withSalary / facts.total) * 100) : 0;
  const newest = relativeAge(facts.newest, now);
  return (
    <section className={styles.hero} aria-labelledby="home-heading">
      <RunningHead
        label="Remote developer job index"
        meta={newest ? `Newest listing ${newest}` : undefined}
      />
      <div className={styles.heroGrid}>
        <div>
          <h1 id="home-heading" className={styles.title}>
            Remote developer jobs,{' '}
            <span className={styles.titleQuiet}>with the facts up front.</span>
          </h1>
          <p className={styles.lede}>
            <strong>{formatCount(facts.total)}</strong> active listings from{' '}
            <strong>{facts.sources}</strong> job boards. Each one says where you can work from, what
            it pays when the employer discloses it, how recent it is and where it came from. No
            account needed.
          </p>
          <QuickSearch id="hero-search" track="home" />
        </div>
        <div>
          <h2 className={styles.factsTitle}>The index right now</h2>
          <StatGrid
            items={[
              { value: formatCount(facts.total), label: 'Active listings' },
              { value: facts.sources, label: 'Source job boards' },
              {
                value: formatCount(facts.withSalary),
                label: 'With a disclosed salary',
                note: `${share}% of listings`,
              },
              ...(newest ? [{ value: newest, label: 'Newest listing' }] : []),
            ]}
          />
        </div>
      </div>
    </section>
  );
}

export function HowItWorks({ sources }: { sources: number }) {
  const steps: { title: string; text: ReactNode }[] = [
    {
      title: 'Search the index',
      text: `Listings from ${sources} job boards, collected on a schedule twice a day. Filter by skill, location, seniority, job type, source and disclosed salary.`,
    },
    {
      title: 'Save and track',
      text: 'Bookmark roles and move them through Saved, Applied, Interviewing and Offer. It all stays in this browser; export a CSV whenever you like.',
    },
    {
      title: 'Apply at the source',
      text: 'Every listing links to the original posting. Confirm location eligibility and the details there before you apply.',
    },
  ];
  return (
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
