import { CircleAlert } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import styles from './Field.module.css';

export const fieldStyles = styles;

/** Label + control + hint/error, stacked. The label is always visible unless `hideLabel`. */
export function Field({
  id,
  label,
  hint,
  error,
  hideLabel = false,
  children,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  hideLabel?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : styles.label}>
        {label}
      </label>
      {children}
      {hint && (
        <p className={styles.hint} id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <p className={styles.error} role="alert" id={id} data-field-error="">
      <CircleAlert size={16} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** A text input with an optional decorative leading icon. */
export function TextInput({
  icon,
  className,
  ...props
}: ComponentProps<'input'> & { icon?: ReactNode }) {
  return (
    <span className={icon ? `${styles.control} ${styles.withIcon}` : styles.control}>
      {icon && (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      )}
      <input {...props} className={[styles.input, className].filter(Boolean).join(' ')} />
    </span>
  );
}

export function Select({
  inline = false,
  className,
  ...props
}: ComponentProps<'select'> & { inline?: boolean }) {
  return (
    <select
      {...props}
      className={[styles.select, inline && styles.selectInline, className]
        .filter(Boolean)
        .join(' ')}
    />
  );
}

/** Checkbox or radio with its label wrapped around it. */
export function Choice({
  label,
  className,
  ...props
}: ComponentProps<'input'> & { label: ReactNode }) {
  return (
    <label className={[styles.choice, className].filter(Boolean).join(' ')}>
      <input {...props} />
      <span>{label}</span>
    </label>
  );
}
