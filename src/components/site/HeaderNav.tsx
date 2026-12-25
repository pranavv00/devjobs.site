'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Bookmark, Menu, X } from 'lucide-react';
import { useSavedJobs } from '@/shared/storage';
import { PRIMARY_NAV, SAVED_LINK, isCurrent, liveLinks } from './nav-config';
import styles from './SiteHeader.module.css';

const links = liveLinks(PRIMARY_NAV);

/** Desktop primary navigation with the current section marked. */
export function PrimaryNav() {
  const pathname = usePathname() ?? '/';
  return (
    <nav aria-label="Main" className={styles.primary}>
      <ul role="list">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              prefetch={link.dynamic ? false : undefined}
              className={styles.navLink}
              aria-current={isCurrent(link, pathname) ? 'page' : undefined}
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Saved-jobs entry. The count slot is always reserved so it never shifts the header. */
export function SavedLink() {
  const pathname = usePathname() ?? '/';
  const { savedJobs } = useSavedJobs();
  const count = savedJobs.length;
  return (
    <Link
      href={SAVED_LINK.href}
      className={styles.saved}
      aria-current={isCurrent(SAVED_LINK, pathname) ? 'page' : undefined}
      aria-label={count ? `Saved jobs, ${count}` : 'Saved jobs'}
      data-saved-link=""
    >
      <Bookmark size={18} aria-hidden="true" />
      <span className={styles.savedLabel}>{SAVED_LINK.label}</span>
      <span className={styles.count} data-empty={count ? undefined : ''} aria-hidden="true">
        {count > 99 ? '99+' : count || ''}
      </span>
    </Link>
  );
}

/**
 * Mobile menu. A native <details> disclosure, so it opens without JavaScript; once hydrated it
 * also closes on navigation, Escape and outside clicks.
 */
export function MobileMenu() {
  const pathname = usePathname() ?? '/';
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    ref.current?.removeAttribute('open');
  }, [pathname]);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const menu = ref.current;
      if (event.key === 'Escape' && menu?.open) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    }
    function onClick(event: MouseEvent) {
      const menu = ref.current;
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false;
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, []);
  return (
    <details className={styles.menu} ref={ref} data-mobile-menu="">
      <summary className={styles.menuButton} aria-label="Menu">
        <Menu className={styles.menuOpenIcon} size={20} aria-hidden="true" />
        <X className={styles.menuCloseIcon} size={20} aria-hidden="true" />
      </summary>
      {/*
        Close on any link tap, not only when the path changes: a link to the page you are on, or to
        the same path with other query params (Jobs from /jobs?skill=react), navigates without a
        pathname change, so the effect above never fires and the panel would stay over the page.
      */}
      <nav
        aria-label="Main"
        className={styles.menuPanel}
        onClick={(event) => {
          // A modified click opens a new tab and leaves this page as it is, so the menu stays.
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          if (!(event.target as Element).closest('a')) return;
          ref.current?.removeAttribute('open');
          // The link just tapped is now hidden; hand focus back to the menu button.
          ref.current?.querySelector('summary')?.focus();
        }}
      >
        <ul role="list">
          {[...links, SAVED_LINK].map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                prefetch={link.dynamic ? false : undefined}
                className={styles.menuLink}
                aria-current={isCurrent(link, pathname) ? 'page' : undefined}
              >
                {link.label === SAVED_LINK.label ? 'Saved jobs' : link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}
