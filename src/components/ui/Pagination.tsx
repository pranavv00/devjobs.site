import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import styles from './Pagination.module.css';

/** 1 … 4 5 6 … 480: first, last, and a window around the current page. */
function pageWindow(page: number, pages: number): (number | 'gap')[] {
  const wanted = new Set([1, pages, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((n) => wanted.add(n));
  if (page >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((n) => wanted.add(n));
  const sorted = [...wanted].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const out: (number | 'gap')[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push('gap');
    out.push(n);
  });
  return out;
}

/**
 * Crawlable pagination: every page is a plain link (no prefetch; result pages render on demand).
 * `summary` is a short line such as "Showing 13–24 of 5,757".
 */
export function Pagination({
  page,
  pages,
  hrefFor,
  summary,
  label = 'Pagination',
}: {
  page: number;
  pages: number;
  hrefFor: (page: number) => string;
  summary?: string;
  label?: string;
}) {
  if (pages <= 1) return summary ? <p className={styles.summary}>{summary}</p> : null;
  return (
    <nav className={styles.nav} aria-label={label} data-pagination="">
      <div className={styles.edge}>
        {page > 1 ? (
          <Link prefetch={false} className={styles.step} href={hrefFor(page - 1)} rel="prev">
            <ArrowLeft size={16} aria-hidden="true" />
            Previous<span className="sr-only"> page</span>
          </Link>
        ) : (
          <span className={`${styles.step} ${styles.disabled}`} aria-hidden="true">
            <ArrowLeft size={16} />
            Previous
          </span>
        )}
      </div>
      <ol role="list" className={styles.pages}>
        {pageWindow(page, pages).map((item, index) =>
          item === 'gap' ? (
            <li key={`gap-${index}`} className={styles.gap} aria-hidden="true">
              …
            </li>
          ) : (
            <li key={item}>
              <Link
                prefetch={false}
                className={styles.page}
                href={hrefFor(item)}
                aria-current={item === page ? 'page' : undefined}
                aria-label={`Page ${item}`}
              >
                {item.toLocaleString('en-US')}
              </Link>
            </li>
          ),
        )}
      </ol>
      <p className={styles.compactStatus}>
        {page.toLocaleString('en-US')} / {pages.toLocaleString('en-US')}
      </p>
      <div className={`${styles.edge} ${styles.edgeEnd}`}>
        {page < pages ? (
          <Link prefetch={false} className={styles.step} href={hrefFor(page + 1)} rel="next">
            Next<span className="sr-only"> page</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        ) : (
          <span className={`${styles.step} ${styles.disabled}`} aria-hidden="true">
            Next
            <ArrowRight size={16} />
          </span>
        )}
      </div>
      {summary && <p className={styles.summary}>{summary}</p>}
    </nav>
  );
}
