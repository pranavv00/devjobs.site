'use client';
import { useSyncExternalStore } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { THEME_EVENT, THEME_STORAGE_KEY, type ThemeChoice } from './theme';
import styles from './SiteHeader.module.css';

const ORDER: ThemeChoice[] = ['system', 'light', 'dark'];
const ICONS = { system: Monitor, light: Sun, dark: Moon };
const NAMES = { system: 'system', light: 'light', dark: 'dark' };

function readChoice(): ThemeChoice {
  const value = document.documentElement.dataset.theme;
  return value === 'light' || value === 'dark' ? value : 'system';
}
function subscribe(callback: () => void) {
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function apply(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
  try {
    if (choice === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    /* The choice still applies for this page view. */
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

/**
 * Cycles system → light → dark. "System" follows the OS setting; the other two persist in
 * localStorage and are applied before first paint by the inline theme script.
 */
export function ThemeToggle() {
  const choice = useSyncExternalStore(subscribe, readChoice, () => 'system' as const);
  const next = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length];
  const Icon = ICONS[choice];
  return (
    <button
      type="button"
      className={styles.iconButton}
      onClick={() => apply(next)}
      aria-label={`Colour theme: ${NAMES[choice]}. Switch to ${NAMES[next]}`}
      title={`Theme: ${NAMES[choice]}`}
      data-theme-toggle={choice}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}
