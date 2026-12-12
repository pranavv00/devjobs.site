export type ThemeChoice = 'system' | 'light' | 'dark';
export const THEME_STORAGE_KEY = 'devjobs-theme';
export const THEME_EVENT = 'devjobs-theme';

/**
 * Runs synchronously in <head> before first paint: applies a stored light/dark choice and marks
 * that JavaScript is available (CSS uses [data-js] for progressive enhancements).
 */
export const THEME_SCRIPT = `(function(){var d=document.documentElement;d.setAttribute('data-js','');try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t==='light'||t==='dark')d.setAttribute('data-theme',t)}catch(e){}})()`;
