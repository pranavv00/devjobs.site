import Link from 'next/link';
import { filtersToParams, type JobFilters } from '@/shared/jobs';
import { RemovableChip } from '@/components/ui/Badge';
import styles from './ActiveFilters.module.css';

export interface ActiveFilter {
  label: string;
  value: string;
  /** The filters with this one removed. */
  without: Partial<JobFilters>;
}

export function jobsUrl(filters: JobFilters, page = 1): string {
  const params = filtersToParams(filters);
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return `/jobs${query ? `?${query}` : ''}`;
}

/** Every active filter as a removable chip (a real link), plus "Clear all filters". */
export function ActiveFilters({ filters, items }: { filters: JobFilters; items: ActiveFilter[] }) {
  if (!items.length) return null;
  return (
    <div className={styles.bar} data-active-filters="">
      <h3 className="sr-only">Active filters</h3>
      <ul role="list" className={styles.list}>
        {items.map((item) => (
          <li key={item.label}>
            <RemovableChip
              href={jobsUrl({ ...filters, ...item.without })}
              label={item.label}
              value={item.value}
            />
          </li>
        ))}
      </ul>
      <Link href="/jobs" prefetch={false} scroll={false} className={styles.clear}>
        Clear all filters
      </Link>
    </div>
  );
}
