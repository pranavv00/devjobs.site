import type { ReactNode } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Prose } from '@/components/ui/Prose';
import styles from './ArticleLayout.module.css';

/**
 * Long-form page: running head, h1 and lede, then a prose column with an optional aside
 * (facts, contents, related links) beside it on wide screens.
 */
export function ArticleLayout({
  label,
  title,
  lede,
  meta,
  aside,
  children,
  after,
}: {
  label: string;
  title: string;
  lede?: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  after?: ReactNode;
}) {
  return (
    <div className="container">
      <PageHeader label={label} meta={meta} title={title} lede={lede} />
      <div className={aside ? `${styles.body} ${styles.withAside}` : styles.body}>
        <Prose as="article" data-prose="">
          {children}
        </Prose>
        {aside && <aside className={styles.aside}>{aside}</aside>}
      </div>
      {after}
    </div>
  );
}

/** A titled block for the article aside. */
export function AsideBlock({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <h2 className={styles.asideTitle}>{title}</h2>
      {children}
      {note && <p className={styles.asideNote}>{note}</p>}
    </div>
  );
}
