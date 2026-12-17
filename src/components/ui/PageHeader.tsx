import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './PageHeader.module.css';

export interface Crumb {
  name: string;
  href?: string;
  /** Replaces the default link to `href`, e.g. one that remembers state (JobsCrumb). */
  link?: ReactNode;
}

/** Visible breadcrumbs. The last item is the current page and is not a link. */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className={styles.crumbs}>
      <ol role="list">
        {items.map((item, index) =>
          item.href && index < items.length - 1 ? (
            <li key={item.name}>
              {item.link ?? (
                <Link href={item.href} prefetch={false}>
                  {item.name}
                </Link>
              )}
            </li>
          ) : (
            <li key={item.name}>
              <span aria-current="page">{item.name}</span>
            </li>
          ),
        )}
      </ol>
    </nav>
  );
}

/** A mono "running head" line: section name on the left, optional live metadata on the right. */
export function RunningHead({ label, meta }: { label: ReactNode; meta?: ReactNode }) {
  return (
    <div className={styles.runningHead}>
      <span>{label}</span>
      {meta && <span className={styles.runningMeta}>{meta}</span>}
    </div>
  );
}

/**
 * The top of every page: optional breadcrumbs, running head, the page's single h1, a lede,
 * and optional actions or extra content (stats, search).
 */
export function PageHeader({
  title,
  lede,
  label,
  meta,
  breadcrumbs,
  actions,
  children,
  ruled = false,
  wide = false,
  titleId,
}: {
  title: ReactNode;
  lede?: ReactNode;
  label?: ReactNode;
  meta?: ReactNode;
  breadcrumbs?: Crumb[];
  actions?: ReactNode;
  children?: ReactNode;
  ruled?: boolean;
  wide?: boolean;
  titleId?: string;
}) {
  return (
    <header
      className={[styles.header, ruled && styles.ruled, wide && styles.wide]
        .filter(Boolean)
        .join(' ')}
      data-page-header=""
    >
      {breadcrumbs && <Breadcrumbs items={breadcrumbs} />}
      {label && <RunningHead label={label} meta={meta} />}
      <div className={styles.row}>
        <div>
          <h1 className={styles.title} id={titleId}>
            {title}
          </h1>
          {lede && <p className={styles.lede}>{lede}</p>}
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
      {children && <div className={styles.extra}>{children}</div>}
    </header>
  );
}
