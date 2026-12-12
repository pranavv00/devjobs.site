import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import styles from './LinkGrid.module.css';

export interface LinkGridItem {
  href: string;
  label: string;
  /** A real count from the catalog. Omit rather than guess. */
  count?: number;
  countLabel?: string;
  description?: ReactNode;
}

/**
 * Browse-by links (categories, facets, companies) with optional counts. Columns flow from the
 * container width; `minColumn` sets the narrowest column.
 */
export function LinkGrid({
  items,
  minColumn = '16rem',
  countLabel = 'jobs',
}: {
  items: LinkGridItem[];
  minColumn?: string;
  countLabel?: string;
}) {
  return (
    <ul
      role="list"
      className={styles.grid}
      style={{ '--link-grid-min': minColumn } as CSSProperties}
      data-link-grid=""
    >
      {items.map((item) => (
        <li key={item.href} className={styles.item}>
          <Link href={item.href} prefetch={false} className={styles.link}>
            <span className={styles.label}>{item.label}</span>
            {item.count !== undefined && (
              <span className={styles.count}>
                {item.count.toLocaleString('en-US')}
                <span className="sr-only"> {item.countLabel ?? countLabel}</span>
              </span>
            )}
            {item.description && <span className={styles.description}>{item.description}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
