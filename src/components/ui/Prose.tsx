import type { ReactNode } from 'react';
import styles from './Prose.module.css';

/** Typographic styles for long-form content. Pick the element with `as`. */
export function Prose({
  children,
  as: Tag = 'div',
  compact = false,
  className,
  ...rest
}: {
  children: ReactNode;
  as?: 'div' | 'article' | 'section';
  compact?: boolean;
  className?: string;
} & { [key: `data-${string}`]: string }) {
  return (
    <Tag
      className={[styles.prose, compact && styles.compact, className].filter(Boolean).join(' ')}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** Small print at the end of a prose block (e.g. "Last updated"). */
export function ProseNote({ children }: { children: ReactNode }) {
  return <p className={styles.muted}>{children}</p>;
}
