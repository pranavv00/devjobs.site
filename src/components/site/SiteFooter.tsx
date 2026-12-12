import Link from 'next/link';
import { Wordmark } from './Wordmark';
import { FOOTER_GROUPS, liveLinks } from './nav-config';
import styles from './SiteFooter.module.css';

export function SiteFooter() {
  return (
    <footer className={styles.footer} data-site-footer="">
      <div className={`container ${styles.inner}`}>
        <div className={styles.about}>
          <Wordmark />
          <p className={styles.statement}>
            The honest remote developer job index. Every listing shows where you can work from, the
            salary when the employer discloses it, how recent it is, and where it came from.
          </p>
          <p className={styles.note}>
            No account. Saved jobs stay in this browser. Applications happen on the original job
            board.
          </p>
        </div>
        {FOOTER_GROUPS.map((group) => (
          <nav className={styles.group} key={group.title} aria-label={group.title}>
            <h2 className={styles.groupTitle}>{group.title}</h2>
            <ul role="list">
              {liveLinks(group.links).map((link) => (
                <li key={link.href}>
                  {link.external ? (
                    <a
                      href={link.href}
                      className={styles.link}
                      {...(link.href.startsWith('http')
                        ? { target: '_blank', rel: 'noopener noreferrer' }
                        : {})}
                    >
                      {link.label}
                      {link.href.startsWith('http') && (
                        <span className="sr-only"> (opens in a new tab)</span>
                      )}
                    </a>
                  ) : (
                    <Link href={link.href} prefetch={false} className={styles.link}>
                      {link.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className={`container ${styles.base}`}>
        <p>© {new Date().getUTCFullYear()} DevJobs</p>
        <p>
          Listings are summaries of third-party postings. Confirm details at the source before
          applying.
        </p>
      </div>
    </footer>
  );
}
