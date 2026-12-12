import { Wordmark } from './Wordmark';
import { MobileMenu, PrimaryNav, SavedLink } from './HeaderNav';
import { ThemeToggle } from './ThemeToggle';
import styles from './SiteHeader.module.css';

export function SiteHeader() {
  return (
    <header className={styles.header} data-site-header="">
      <div className={`container ${styles.inner}`}>
        <Wordmark />
        <PrimaryNav />
        <div className={styles.tools}>
          <SavedLink />
          <ThemeToggle />
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}
