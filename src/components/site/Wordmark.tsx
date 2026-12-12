import Link from 'next/link';
import styles from './Wordmark.module.css';

/**
 * `/_ devjobs.` — a path separator and a cursor, then the name. The glyph is set in the mono
 * face and the accent colour; the name in the sans at heavy weight.
 */
export function Wordmark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <Link
      href="/"
      className={size === 'lg' ? `${styles.wordmark} ${styles.lg}` : styles.wordmark}
      aria-label="DevJobs home"
    >
      <span className={styles.glyph} aria-hidden="true">
        /_
      </span>
      <span className={styles.name} aria-hidden="true">
        devjobs<span className={styles.dot}>.</span>
      </span>
    </Link>
  );
}
