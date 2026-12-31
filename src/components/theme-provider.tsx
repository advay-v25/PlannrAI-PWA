'use client';

import { showIcons } from '@/lib/look-icons';
import { wipeFrom } from '@/lib/wipe';
import React, { createContext, useCallback, useContext, useEffect, useState, useMemo, useSyncExternalStore } from 'react';

interface ThemeContextType {
  theme: string | undefined;
  /** With the button that was tapped, the new look spreads out from it. */
  setTheme: (theme: string, button?: Element | null) => void;
  resolvedTheme: 'light' | 'dark';
  themes: string[];
  systemTheme: 'light' | 'dark';
}

const ThemeContext = createContext<ThemeContextType>({
  theme: 'system',
  setTheme: () => {},
  resolvedTheme: 'dark',
  themes: ['light', 'dark', 'system'],
  systemTheme: 'dark',
});

const DARK = '(prefers-color-scheme: dark)';
const onSystemChange = (changed: () => void) => {
  const media = window.matchMedia(DARK);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
};
const systemNow = () => (window.matchMedia(DARK).matches ? 'dark' : 'light');
const lookOf = (theme: string, system: 'light' | 'dark') => (theme === 'system' ? system : theme === 'light' ? 'light' : 'dark');
const never = () => () => {};
/** A browser can block storage. That must not take the whole app down. */
const savedIn = (key: string) => {
  try { return localStorage.getItem(key); } catch { return null; }
};

export function ThemeProvider({
  children,
  defaultTheme = 'system',
  storageKey = 'plannrai-theme',
  attribute = 'class',
}: {
  children: React.ReactNode;
  defaultTheme?: string;
  storageKey?: string;
  attribute?: string;
  enableSystem?: boolean;
  disableTransitionOnChange?: boolean;
  [key: string]: any;
}) {
  // Neither is known on the server, so the page starts with the defaults there
  const systemTheme = useSyncExternalStore<'light' | 'dark'>(onSystemChange, systemNow, () => 'dark');
  const saved = useSyncExternalStore(never, () => savedIn(storageKey), () => null);
  const [chosen, setChosen] = useState<string | null>(null);
  const theme = chosen ?? (saved || defaultTheme);

  const resolvedTheme = lookOf(theme, systemTheme);

  const showOnPage = useCallback((look: 'light' | 'dark') => {
    const root = document.documentElement;
    if (attribute === 'class') {
      root.classList.remove('light', 'dark');
      root.classList.add(look);
    } else {
      root.setAttribute(attribute, look);
    }
    showIcons(look);
  }, [attribute]);

  // Not a layout effect: the first render is always dark, and would be seen on loading
  useEffect(() => showOnPage(resolvedTheme), [resolvedTheme, showOnPage]);

  const setTheme = useCallback((newTheme: string, button?: Element | null) => {
    try {
      localStorage.setItem(storageKey, newTheme);
    } catch {
      // ignore
    }
    const look = lookOf(newTheme, systemTheme);
    if (look === resolvedTheme) return setChosen(newTheme);
    wipeFrom(button, () => {
      // Here and not only in the effect: a wipe takes its picture right after this
      showOnPage(look);
      setChosen(newTheme);
    });
  }, [storageKey, systemTheme, resolvedTheme, showOnPage]);

  const value = useMemo(
    () => ({
      theme,
      setTheme,
      resolvedTheme,
      themes: ['light', 'dark', 'system'],
      systemTheme,
    }),
    [theme, setTheme, resolvedTheme, systemTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

