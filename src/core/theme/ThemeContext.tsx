import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';

export type AppView = 'home' | 'pomodoro' | 'reminder' | 'notes';
export type ServiceKey = 'pomodoro' | 'reminder' | 'notes';
export type ThemeMode = 'light' | 'dark';

export type ThemeMap = Record<ServiceKey, ThemeMode>;

const THEME_STORAGE_KEY = STORAGE_KEYS.THEMES;

const DEFAULT_THEMES: ThemeMap = {
  pomodoro: 'light',
  reminder: 'light',
  notes: 'light'
};

interface ThemeContextValue {
  themes: ThemeMap;
  toggleTheme: (service: ServiceKey) => void;
  getTheme: (service: ServiceKey) => ThemeMode;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  activeView,
  children
}: {
  activeView: AppView;
  children: ReactNode;
}) {
  const [themes, setThemes] = useState<ThemeMap>(() => {
    try {
      const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ThemeMap>;
        return {
          pomodoro: parsed.pomodoro === 'dark' ? 'dark' : 'light',
          reminder: parsed.reminder === 'dark' ? 'dark' : 'light',
          notes: parsed.notes === 'dark' ? 'dark' : 'light'
        };
      }
    } catch {
      // Use defaults.
    }
    return DEFAULT_THEMES;
  });

  useEffect(() => {
    let mounted = true;
    localStore.get<ThemeMap>(THEME_STORAGE_KEY, DEFAULT_THEMES).then((stored) => {
      if (!mounted) return;
      setThemes({
        pomodoro: stored.pomodoro === 'dark' ? 'dark' : 'light',
        reminder: stored.reminder === 'dark' ? 'dark' : 'light',
        notes: stored.notes === 'dark' ? 'dark' : 'light'
      });
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const body = document.body;
    body.setAttribute('data-view', activeView);
    body.setAttribute('data-pomo-theme', themes.pomodoro);
    body.setAttribute('data-rem-theme', themes.reminder);
    body.setAttribute('data-notes-theme', themes.notes);
  }, [activeView, themes]);

  const toggleTheme = useCallback((service: ServiceKey) => {
    setThemes((prev) => {
      const next: ThemeMap = {
        ...prev,
        [service]: prev[service] === 'dark' ? 'light' : 'dark'
      };
      void localStore.set(THEME_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const getTheme = useCallback((service: ServiceKey) => themes[service], [themes]);

  return (
    <ThemeContext.Provider value={{ themes, toggleTheme, getTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useAppTheme must be used inside ThemeProvider');
  }
  return ctx;
}
