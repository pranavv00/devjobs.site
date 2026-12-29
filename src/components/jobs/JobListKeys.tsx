'use client';
import type { KeyboardEvent, ReactNode } from 'react';

/**
 * Keyboard shortcuts for a list of job rows: with focus on a row (Tab to a job title), `j` / `k`
 * move to the next / previous job, `s` saves or unsaves it and `o` opens it.
 *
 * The keys only act while focus is inside a row, never page-wide, so typing elsewhere is never
 * captured and no setting to turn them off is needed (WCAG 2.1.4, "active only on focus").
 * Modified keys (Ctrl/Cmd/Alt) and form fields are left alone. Without JavaScript nothing changes:
 * Tab and Enter still work as before.
 *
 * Reads the row markup from JobRow: `[data-job-row]`, its title link `a[data-track-view]` and the
 * save button `[data-save-toggle]`.
 */
export function JobListKeys({ children }: { children: ReactNode }) {
  return (
    <div onKeyDown={onKeyDown} data-job-keys="">
      {children}
    </div>
  );
}

function titleLink(row: Element): HTMLAnchorElement | null {
  return row.querySelector('a[data-track-view]') ?? row.querySelector('a[href]');
}

function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  // Shift is left to other tools (and Shift+letter is a different key); CapsLock still works
  // because the key is lowercased below.
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    return;
  if (event.nativeEvent.isComposing) return;
  const target = event.target as HTMLElement;
  if (target.closest('input, select, textarea, [contenteditable="true"]')) return;
  const row = target.closest('[data-job-row]');
  if (!row) return;
  const key = event.key.toLowerCase();
  if (key === 'j' || key === 'k') {
    const rows = [...event.currentTarget.querySelectorAll('[data-job-row]')];
    const next = rows[rows.indexOf(row) + (key === 'j' ? 1 : -1)];
    const link = next && titleLink(next);
    if (!link) return; // first or last row: stay put rather than wrap around
    event.preventDefault();
    link.focus();
    // Keep the row in view without jumping the page when it already is.
    link.scrollIntoView({ block: 'nearest' });
  } else if (event.repeat) {
    // A held `s` would flip the save on and off; a held `o` would start several navigations.
    return;
  } else if (key === 's') {
    const save = row.querySelector<HTMLButtonElement>('[data-save-toggle]');
    if (!save) return;
    event.preventDefault();
    save.click();
  } else if (key === 'o') {
    const link = titleLink(row);
    if (!link) return;
    event.preventDefault();
    link.click();
  }
}
