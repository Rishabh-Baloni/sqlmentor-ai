'use client';

import { useSyncExternalStore } from 'react';

/** The student's choice. "system" follows the operating system and is the default. */
export type ThemeChoice = 'system' | 'light' | 'dark';

export const THEME_KEY = 'sqlmentor-theme';
const EVENT = 'sqlmentor-theme';

export function readChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

export function applyChoice(choice: ThemeChoice) {
  document.documentElement.classList.toggle('dark', choice === 'dark' || (choice === 'system' && systemDark()));
}

export function saveChoice(choice: ThemeChoice) {
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Storage may be unavailable; the choice then lasts until the page is closed.
  }
  applyChoice(choice);
  window.dispatchEvent(new Event(EVENT));
}

/** Calls back whenever the dark class on <html> changes (the editor follows it). */
export function onThemeChange(callback: () => void) {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

export const isDark = () => document.documentElement.classList.contains('dark');

function subscribe(callback: () => void) {
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const changed = () => {
    if (readChoice() === 'system') applyChoice('system');
    callback();
  };
  window.addEventListener(EVENT, callback);
  window.addEventListener('storage', changed);
  query.addEventListener('change', changed);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener('storage', changed);
    query.removeEventListener('change', changed);
  };
}

/** The saved choice and whether the page is dark now. */
export function useTheme() {
  const choice = useSyncExternalStore(subscribe, readChoice, () => 'system' as ThemeChoice);
  const dark = useSyncExternalStore(onThemeSubscribe, isDark, () => false);
  return { choice, dark, set: saveChoice };
}

const onThemeSubscribe = (callback: () => void) => onThemeChange(callback);
