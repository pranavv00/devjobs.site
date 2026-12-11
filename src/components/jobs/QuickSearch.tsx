import Link from 'next/link';
import { Search } from 'lucide-react';
import { buttonClass } from '@/components/ui/Button';
import styles from './QuickSearch.module.css';

// Shortcuts into structured filters (exact skill and role matches, not keyword search).
const POPULAR = [
  { label: 'React', href: '/jobs?skill=react' },
  { label: 'Python', href: '/jobs?skill=python' },
  { label: 'TypeScript', href: '/jobs?skill=typescript' },
  { label: 'Backend', href: '/jobs?role=backend' },
];

/**
 * A plain GET form to /jobs: works before (and without) JavaScript. Used by the home hero and
 * the 404 page; the directory has its own richer form.
 */
export function QuickSearch({
  id,
  label = 'Search job titles, companies, or skills',
  size = 'lg',
  track,
  showPopular = true,
}: {
  id: string;
  label?: string;
  size?: 'md' | 'lg';
  track?: string;
  showPopular?: boolean;
}) {
  return (
    <div className={size === 'lg' ? `${styles.wrap} ${styles.lg}` : styles.wrap}>
      <form
        action="/jobs"
        method="get"
        role="search"
        className={styles.form}
        data-track-search={track}
      >
        <label className="sr-only" htmlFor={id}>
          {label}
        </label>
        <Search className={styles.icon} size={20} aria-hidden="true" />
        <input
          id={id}
          name="q"
          type="search"
          className={styles.input}
          placeholder="Job title, company or skill"
          maxLength={150}
          autoComplete="off"
          enterKeyHint="search"
        />
        <button type="submit" className={buttonClass({ variant: 'primary' }, styles.submit)}>
          Search jobs
        </button>
      </form>
      {showPopular && (
        <p className={styles.popular}>
          <span className={styles.popularLabel}>Popular</span>
          {POPULAR.map((item) => (
            <Link key={item.href} href={item.href} prefetch={false}>
              {item.label}
            </Link>
          ))}
        </p>
      )}
    </div>
  );
}
