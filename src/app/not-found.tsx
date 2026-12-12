import { FileQuestion } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { ButtonLink } from '@/components/ui/Button';
import { RunningHead } from '@/components/ui/PageHeader';
import { QuickSearch } from '@/components/jobs/QuickSearch';
import styles from './status-page.module.css';

export default function NotFound() {
  return (
    <div className={`container ${styles.page}`}>
      <RunningHead label="Error 404" meta="Page not found" />
      <EmptyState
        level={1}
        icon={<FileQuestion size={20} />}
        title="This page isn’t here"
        actions={
          <>
            <ButtonLink href="/jobs" variant="primary">
              Browse current jobs
            </ButtonLink>
            <ButtonLink href="/" variant="secondary">
              Go to the home page
            </ButtonLink>
          </>
        }
        aside={
          <>
            <p className={styles.asideTitle}>Or search the index</p>
            <QuickSearch id="not-found-search" size="md" showPopular={false} />
          </>
        }
      >
        The link may be outdated, or the listing may have been removed from its source. Jobs leave
        the index once they are older than 30 days or past their expiry date.
      </EmptyState>
    </div>
  );
}
