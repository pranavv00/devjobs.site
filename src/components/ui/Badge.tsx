import Link from 'next/link';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './Badge.module.css';

export type Tone = 'neutral' | 'accent' | 'positive' | 'caution' | 'danger';

/** A short status word (Archived, New, 2 of 3 skills). Always text, never colour alone. */
export function Badge({
  tone = 'neutral',
  icon,
  children,
  title,
}: {
  tone?: Tone;
  icon?: ReactNode;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span className={`${styles.badge} ${styles[tone]}`} title={title}>
      {icon}
      {children}
    </span>
  );
}

/** A data value, such as a technology tag. Not interactive. */
export function Chip({ children, more }: { children: ReactNode; more?: boolean }) {
  return (
    <span className={more ? `${styles.chip} ${styles.chipMore}` : styles.chip}>{children}</span>
  );
}

/** An active filter: a crawlable link to the same page without that filter. */
export function RemovableChip({
  href,
  label,
  value,
  onClick,
}: {
  href: string;
  label: string;
  value: string;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      scroll={false}
      className={styles.removable}
      aria-label={`Remove filter ${label}: ${value}`}
      onClick={onClick}
      data-active-filter=""
    >
      <span>
        <span className={styles.removableLabel}>{label}: </span>
        {value}
      </span>
      <X size={14} aria-hidden="true" />
    </Link>
  );
}
