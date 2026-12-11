import Link from 'next/link';
import type { ComponentProps } from 'react';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'ink';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonStyle {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  iconOnly?: boolean;
}

/** Class names for anything that should look like a button (<button>, <a>, <Link>). */
export function buttonClass(
  { variant = 'secondary', size = 'md', block, iconOnly }: ButtonStyle = {},
  extra?: string,
): string {
  return [
    styles.button,
    styles[variant],
    size !== 'md' && styles[size],
    block && styles.block,
    iconOnly && styles.iconOnly,
    extra,
  ]
    .filter(Boolean)
    .join(' ');
}

type ButtonProps = ComponentProps<'button'> & ButtonStyle;

export function Button({ variant, size, block, iconOnly, className, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={buttonClass({ variant, size, block, iconOnly }, className)}
    />
  );
}

type ButtonLinkProps = ComponentProps<typeof Link> & ButtonStyle;

/** Internal navigation styled as a button. */
export function ButtonLink({
  variant,
  size,
  block,
  iconOnly,
  className,
  ...props
}: ButtonLinkProps) {
  return <Link {...props} className={buttonClass({ variant, size, block, iconOnly }, className)} />;
}
