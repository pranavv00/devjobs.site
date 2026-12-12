import { AlertTriangle, CircleAlert, CircleCheck, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './Notice.module.css';

export type NoticeTone = 'info' | 'caution' | 'danger' | 'positive';

const ICONS = { info: Info, caution: AlertTriangle, danger: CircleAlert, positive: CircleCheck };

/**
 * An inline message about the page or a piece of data. Tone is always paired with an icon and
 * wording. Pass role="status" for polite announcements or role="alert" for failures.
 */
export function Notice({
  tone = 'info',
  title,
  children,
  role,
  compact,
  ...rest
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  role?: 'status' | 'alert';
  compact?: boolean;
} & { [key: `data-${string}`]: string }) {
  const Icon = ICONS[tone];
  return (
    <div
      className={[styles.notice, styles[tone], compact && styles.compact].filter(Boolean).join(' ')}
      role={role}
      {...rest}
    >
      <Icon className={styles.icon} size={18} aria-hidden="true" />
      <div className={styles.body}>
        {title && <strong className={styles.title}>{title}</strong>}
        {children}
      </div>
    </div>
  );
}
