/**
 * ClawStack Studios Circular Reveal Theme Engine (`ThemeContext.tsx`)
 *
 * Transposed from ClawChives & PinchPad with modern-web-guidance refinements:
 * - Supports `light | dark | auto` persisted in `localStorage` (`hc_theme`)
 * - Updates both `<html class="light|dark">` and `<meta name="color-scheme">`
 * - Animates a 500ms circular `clipPath` ripple from click coordinates `(x, y)`
 *   on `::view-transition-new(root)` using `document.startViewTransition` + `flushSync`
 * - Respects `prefers-reduced-motion: reduce`, OS theme changes in `auto` mode,
 *   and cross-tab `storage` synchronization
 */

import { Monitor, Moon, Sun } from 'lucide-react';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';

export type ThemeMode = 'light' | 'dark' | 'auto';
export type ResolvedTheme = 'light' | 'dark';

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  systemTheme: ResolvedTheme;
  setTheme: (next: ThemeMode, clientX?: number, clientY?: number) => Promise<void>;
}

const STORAGE_KEY = 'hc_theme';
const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw;
  } catch {
    // Storage unavailable (private mode or blocked)
  }
  return 'dark';
}

function resolveEffectiveTheme(mode: ThemeMode): ResolvedTheme {
  return mode === 'auto' ? getSystemTheme() : mode;
}

function applyDomTheme(mode: ThemeMode): ResolvedTheme {
  const effective = resolveEffectiveTheme(mode);
  const root = document.documentElement;
  root.classList.toggle('dark', effective === 'dark');
  root.classList.toggle('light', effective === 'light');

  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', mode === 'auto' ? 'light dark' : effective);
  }
  return effective;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => readStoredTheme());
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme());

  const resolvedTheme: ResolvedTheme = theme === 'auto' ? systemTheme : theme;

  useEffect(() => {
    applyDomTheme(theme);
  }, [theme, systemTheme]);

  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => {
      const nextSys: ResolvedTheme = mql.matches ? 'dark' : 'light';
      setSystemTheme(nextSys);
      if (readStoredTheme() === 'auto') {
        applyDomTheme('auto');
      }
    };
    mql.addEventListener('change', onSystemChange);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const next = readStoredTheme();
      setThemeState(next);
      applyDomTheme(next);
    };
    window.addEventListener('storage', onStorage);

    return () => {
      mql.removeEventListener('change', onSystemChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setTheme = useCallback(async (next: ThemeMode, clientX?: number, clientY?: number) => {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Proceed even if storage is blocked
    }

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startVT = (document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    }).startViewTransition;

    if (!startVT || prefersReducedMotion || clientX === undefined || clientY === undefined) {
      applyDomTheme(next);
      setThemeState(next);
      return;
    }

    const transition = startVT.call(document, () => {
      flushSync(() => {
        applyDomTheme(next);
        setThemeState(next);
      });
    });

    try {
      await transition.ready;
      const right = window.innerWidth - clientX;
      const bottom = window.innerHeight - clientY;
      const maxRadius = Math.hypot(Math.max(clientX, right), Math.max(clientY, bottom));

      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${clientX}px ${clientY}px)`,
            `circle(${maxRadius}px at ${clientX}px ${clientY}px)`,
          ],
        },
        {
          duration: 500,
          easing: 'ease-in-out',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    } catch {
      // Transition aborted or unsupported — DOM already updated cleanly
    }
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, systemTheme, setTheme }),
    [theme, resolvedTheme, systemTheme, setTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

export function ThemeToggle() {
  const { theme, systemTheme, setTheme } = useTheme();

  const handleSelect = (next: ThemeMode, e: React.MouseEvent<HTMLButtonElement>) => {
    if (next === theme) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    void setTheme(next, x, y);
  };

  return (
    <div
      role="group"
      aria-label="Theme selection"
      className="flex items-center rounded-full border border-slate-200 bg-slate-100 p-1 shadow-inner transition-colors dark:border-slate-700 dark:bg-slate-800"
    >
      <button
        type="button"
        onClick={(e) => handleSelect('light', e)}
        aria-label="Light mode"
        aria-pressed={theme === 'light'}
        title="Light Mode"
        className={`flex items-center justify-center rounded-full p-1.5 transition-all ${
          theme === 'light'
            ? 'bg-white text-amber-500 shadow-sm'
            : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
        }`}
      >
        <Sun className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={(e) => handleSelect('dark', e)}
        aria-label="Dark mode"
        aria-pressed={theme === 'dark'}
        title="Dark Mode"
        className={`mx-1 flex items-center justify-center rounded-full p-1.5 transition-all ${
          theme === 'dark'
            ? 'bg-slate-700 text-cyan-400 shadow-sm'
            : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
        }`}
      >
        <Moon className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={(e) => handleSelect('auto', e)}
        aria-label={`System theme (currently ${systemTheme})`}
        aria-pressed={theme === 'auto'}
        title={`System Theme (${systemTheme})`}
        className={`flex items-center justify-center rounded-full p-1.5 transition-all ${
          theme === 'auto'
            ? 'bg-white text-cyan-700 shadow-sm dark:bg-slate-700 dark:text-cyan-300'
            : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
        }`}
      >
        <Monitor className="h-4 w-4" />
      </button>
    </div>
  );
}
