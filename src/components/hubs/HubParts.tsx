import { Rss } from 'lucide-react';
import type { ReactNode } from 'react';
import { serializeJsonLd } from '@/shared/seo';
import type { FactRow, RelatedGroup } from '@/shared/hubs';
import { dateTimeUtc } from '@/shared/hub-format';
import { DataTable } from '@/components/ui/DataTable';
import { LinkGrid } from '@/components/ui/LinkGrid';
import { ButtonLink } from '@/components/ui/Button';
import styles from './hubs.module.css';

export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}

/** "Data refreshed 10 Dec 2026, 22:19 UTC": the snapshot time, true for every number on the page. */
export function Refreshed({ at }: { at: string }) {
  return (
    <span className={styles.refreshed} data-refreshed="">
      Data refreshed <time dateTime={at}>{dateTimeUtc(at)}</time>
    </span>
  );
}

export function FeedLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} className={styles.feed} type="application/rss+xml">
      <Rss size={16} aria-hidden="true" />
      RSS feed<span className="sr-only"> for {label}</span>
    </a>
  );
}

/** Links that belong to the page as a whole (feed), set on one line between the lede and stats. */
export function HeaderLinks({ children }: { children: ReactNode }) {
  return <div className={styles.headerLinks}>{children}</div>;
}

/**
 * A share with a thin bar behind the figure, for distributions (pay bands). The bar is
 * decoration: the percentage is the content, so the bar is hidden from assistive technology.
 */
export function ShareBar({ share, label }: { share: number; label: string }) {
  const width = `${Math.max(0, Math.min(1, share)) * 100}%`;
  return (
    <span className={styles.shareBar}>
      <span className={styles.shareTrack} aria-hidden="true">
        <span className={styles.shareFill} style={{ width }} />
      </span>
      <span className={styles.shareValue}>{label}</span>
    </span>
  );
}

/** Jump links to each letter of an A–Z index ("#" collects names that start with a digit). */
export function LetterIndex({ letters, label }: { letters: string[]; label: string }) {
  return (
    <nav aria-label={label} className={styles.letters}>
      <ul role="list">
        {letters.map((letter) => (
          <li key={letter}>
            <a href={`#${letterId(letter)}`}>
              {letter === '#' ? (
                <>
                  #<span className="sr-only"> (other)</span>
                </>
              ) : (
                letter
              )}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
export const letterId = (letter: string) => `letter-${letter === '#' ? 'other' : letter}`;

export function FactsTable({ caption, rows }: { caption: string; rows: FactRow[] }) {
  return (
    <DataTable
      caption={caption}
      columns={[
        { key: 'label', header: 'Measure', cell: (row: FactRow) => row.label },
        {
          key: 'value',
          header: 'Value',
          wide: true,
          cell: (row: FactRow) => <span className={styles.factValue}>{row.value}</span>,
        },
        {
          key: 'basis',
          header: 'Based on',
          wide: true,
          cell: (row: FactRow) => <span className={styles.muted}>{row.basis}</span>,
        },
      ]}
      rows={rows}
      rowKey={(row) => row.label}
    />
  );
}

export function RelatedLinks({ groups }: { groups: RelatedGroup[] }) {
  return (
    <div className={styles.groups} data-related="">
      {groups.map((group) => (
        <div key={group.id}>
          <h3 className={styles.groupTitle}>{group.title}</h3>
          <LinkGrid
            minColumn="14rem"
            items={group.links.map((item) => ({
              href: item.href,
              label: item.label,
              count: item.count,
              countLabel: item.countLabel,
              description: item.description,
            }))}
          />
        </div>
      ))}
    </div>
  );
}

export function MethodNote({ children }: { children: ReactNode }) {
  return <div className={styles.method}>{children}</div>;
}

export function MoreLink({
  href,
  note,
  children,
}: {
  href: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.more}>
      {note ? <p className={styles.moreNote}>{note}</p> : <span />}
      <ButtonLink href={href} prefetch={false} variant="secondary">
        {children}
      </ButtonLink>
    </div>
  );
}
