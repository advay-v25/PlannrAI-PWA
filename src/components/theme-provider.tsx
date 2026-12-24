'use client';

import React, { createContext, useCallback, useContext, useEffect, useState, useMemo, useSyncExternalStore } from 'react';

interface ThemeContextType {
  theme: string | undefined;
  setTheme: (theme: string) => void;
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

  const resolvedTheme: 'light' | 'dark' = useMemo(() => {
    if (theme === 'system') {
      return systemTheme;
    }
    return theme === 'light' ? 'light' : 'dark';
  }, [theme, systemTheme]);

  useEffect(() => {
    const root = document.documentElement;
    if (attribute === 'class') {
      root.classList.remove('light', 'dark');
      root.classList.add(resolvedTheme);
    } else {
      root.setAttribute(attribute, resolvedTheme);
    }
  }, [resolvedTheme, attribute]);

  const setTheme = useCallback((newTheme: string) => {
    setChosen(newTheme);
    try {
      localStorage.setItem(storageKey, newTheme);
    } catch {
      // ignore
    }
  }, [storageKey]);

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

