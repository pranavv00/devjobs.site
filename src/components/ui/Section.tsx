import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './Section.module.css';

/** "View all" style link placed at the right of a section head. */
export function SectionAction({
  href,
  children,
  prefetch = false,
}: {
  href: string;
  children: ReactNode;
  prefetch?: boolean;
}) {
  return (
    <Link href={href} prefetch={prefetch} className={styles.action}>
      {children}
      <ArrowRight size={15} aria-hidden="true" />
    </Link>
  );
}

export function SectionHeader({
  id,
  title,
  kicker,
  description,
  action,
  level = 2,
}: {
  id: string;
  title: ReactNode;
  kicker?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  level?: 2 | 3;
}) {
  const Heading = `h${level}` as const;
  return (
    <div className={styles.head}>
      <div>
        {kicker && <span className={styles.kicker}>{kicker}</span>}
        <Heading id={id} className={styles.title}>
          {title}
        </Heading>
        {description && <p className={styles.description}>{description}</p>}
      </div>
      {action}
    </div>
  );
}

/**
 * A titled page section. `split` puts the heading in a left column on wide screens,
 * which suits FAQ and explanatory content.
 */
export function Section({
  id,
  title,
  kicker,
  description,
  action,
  split = false,
  children,
  ...rest
}: {
  id: string;
  title: ReactNode;
  kicker?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  split?: boolean;
  children: ReactNode;
} & { [key: `data-${string}`]: string }) {
  const headingId = `${id}-heading`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={split ? `${styles.section} ${styles.split}` : styles.section}
      {...rest}
    >
      <SectionHeader
        id={headingId}
        title={title}
        kicker={kicker}
        description={description}
        action={action}
      />
      <div>{children}</div>
    </section>
  );
}
