import type { ReactNode } from 'react';
import styles from './StatGrid.module.css';

export interface StatItem {
  /** Already formatted, e.g. "5,757" or "USD 140k". Must come from real data. */
  value: ReactNode;
  label: ReactNode;
  note?: ReactNode;
}

/**
 * Key figures in hairline-separated tiles. A description list, so each value is announced
 * with its label. Tiles wrap at narrow widths; rules only ever appear between tiles.
 */
export function StatGrid({ items, compact = false }: { items: StatItem[]; compact?: boolean }) {
  return (
    <div className={compact ? `${styles.wrap} ${styles.compact}` : styles.wrap}>
      <dl className={styles.grid} data-stat-grid="">
        {items.map((item, index) => (
          <div className={styles.stat} key={index}>
            <dt className={styles.label}>{item.label}</dt>
            <dd className={styles.value}>{item.value}</dd>
            {item.note && <dd className={styles.note}>{item.note}</dd>}
          </div>
        ))}
      </dl>
    </div>
  );
}
