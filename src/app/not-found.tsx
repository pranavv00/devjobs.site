import type { Metadata } from 'next';
import { FileQuestion } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { ButtonLink } from '@/components/ui/Button';
import { RunningHead } from '@/components/ui/PageHeader';
import { LinkGrid } from '@/components/ui/LinkGrid';
import { QuickSearch } from '@/components/jobs/QuickSearch';
import styles from './status-page.module.css';
import local from '@/components/content/StatusPage.module.css';

const PLACES = [
  { href: '/jobs', label: 'All open jobs', description: 'Newest first, with every filter' },
  {
    href: '/jobs?salary=1',
    label: 'Jobs that state a salary',
    description: 'Pay as the listing gives it',
  },
  { href: '/saved', label: 'Your saved jobs', description: 'Kept in this browser' },
  { href: '/matches', label: 'Jobs for your skills', description: 'Matched in your browser' },
];

/**
 * Without this the 404 page inherits the root layout's home-page title and its `index, follow`
 * robots tag, which then sits next to the `noindex` Next adds for 404 responses: screen readers
 * announce the home title on an error page and crawlers get two conflicting directives.
 */
export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <div className={`container ${styles.page}`}>
      <RunningHead label="Error 404" meta="Page not found" />
      <EmptyState
        level={1}
        icon={<FileQuestion size={20} />}
        title="This page isn’t here"
        actions={
          <ButtonLink href="/jobs" variant="primary">
            Browse open jobs
          </ButtonLink>
        }
        aside={
          <>
            <p className={local.asideTitle}>Search the index</p>
            <QuickSearch id="not-found-search" size="md" />
            <div className={local.browse}>
              <p className={local.asideTitle}>Or go to</p>
              <LinkGrid items={PLACES} minColumn="14rem" />
            </div>
          </>
        }
      >
        The address may be mistyped or cut off, or the page may have moved. Job listings keep their
        page for a while after they close, then leave the index along with the source’s copy.
      </EmptyState>
    </div>
  );
}
