'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

export type ThemeId = 'light' | 'dark' | 'solder' | 'blueprint' | 'powered';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  /** colours used for the floppy labels and previews */
  bg: string;
  ink: string;
  accent: string;
}

export const THEMES: ThemeMeta[] = [
  { id: 'light', name: 'Light', tagline: 'Paper & ink', bg: '#f3f4f6', ink: '#0b0c0e', accent: '#7c5cff' },
  { id: 'dark', name: 'Dark', tagline: 'Graphite', bg: '#0b0c0f', ink: '#eceef3', accent: '#b9a6ff' },
  { id: 'solder', name: 'Solder Mask', tagline: 'Green FR-4 & gold', bg: '#092821', ink: '#f3e9d2', accent: '#e6b556' },
  { id: 'blueprint', name: 'Blueprint', tagline: 'Drafting table', bg: '#0f2a55', ink: '#eaf3ff', accent: '#6dc0fa' },
  { id: 'powered', name: 'Powered On', tagline: 'Live signal', bg: '#0c0e12', ink: '#e6fffb', accent: '#2adfc3' },
];

export const THEME_STORAGE_KEY = 'openwell_theme';

interface ThemeContextValue {
  theme: ThemeId;
  setTheme: (theme: ThemeId, origin?: { x: number; y: number }) => void;
  cycleLightDark: (origin?: { x: number; y: number }) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  setTheme: () => {},
  cycleLightDark: () => {},
});

export const useTheme = () => useContext(ThemeContext);

/** Inline script for <head>: applies the saved theme before first paint. */
export const themeBootScript = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(!t){t=window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}document.documentElement.setAttribute('data-theme',t)}catch(e){document.documentElement.setAttribute('data-theme','dark')}})();`;

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>('dark');

  useEffect(() => {
    const current = document.documentElement.getAttribute('data-theme') as ThemeId | null;
    if (current && THEMES.some(t => t.id === current)) setThemeState(current);
  }, []);

  const apply = useCallback((next: ThemeId) => {
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* private mode */ }
    setThemeState(next);
  }, []);

  const setTheme = useCallback((next: ThemeId, origin?: { x: number; y: number }) => {
    if (next === document.documentElement.getAttribute('data-theme')) return;
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!doc.startViewTransition || reduce) {
      apply(next);
      return;
    }
    const x = origin?.x ?? window.innerWidth / 2;
    const y = origin?.y ?? window.innerHeight / 2;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const root = document.documentElement.style;
    root.setProperty('--reveal-x', `${x}px`);
    root.setProperty('--reveal-y', `${y}px`);
    root.setProperty('--reveal-r', `${r}px`);
    doc.startViewTransition(() => {
      flushSync(() => apply(next));
    });
  }, [apply]);

  const cycleLightDark = useCallback((origin?: { x: number; y: number }) => {
    const current = document.documentElement.getAttribute('data-theme');
    setTheme(current === 'light' ? 'dark' : 'light', origin);
  }, [setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, cycleLightDark }}>
      {children}
    </ThemeContext.Provider>
  );
}
