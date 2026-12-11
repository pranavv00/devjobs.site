import type { ReactNode } from 'react';
import styles from './EmptyState.module.css';

type Level = 1 | 2 | 3;

/**
 * Says what is missing, why, and what to do next. Use `level` to keep heading order intact:
 * 1 on error/404 pages, otherwise one below the surrounding section.
 */
export function EmptyState({
  icon,
  title,
  level = 2,
  children,
  actions,
  aside,
  role,
  ...rest
}: {
  icon?: ReactNode;
  title: ReactNode;
  level?: Level;
  children?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
  role?: 'status' | 'alert';
} & { [key: `data-${string}`]: string }) {
  const Heading = `h${level}` as const;
  return (
    <div className={styles.empty} role={role} {...rest}>
      {icon && (
        <span className={styles.mark} aria-hidden="true">
          {icon}
        </span>
      )}
      <Heading className={styles.title}>{title}</Heading>
      {children && <div className={styles.body}>{children}</div>}
      {actions && <div className={styles.actions}>{actions}</div>}
      {aside && <div className={styles.aside}>{aside}</div>}
    </div>
  );
}
