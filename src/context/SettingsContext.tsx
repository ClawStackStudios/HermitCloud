/**
 * Scoped Settings Tab & Timeline Appearance Preferences (`SettingsContext.tsx`)
 *
 * Syncs the active tab between the dual-mode Settings Sidebar and SettingsPage:
 * strictly scoped to `'profile' | 'appearance' | 'agents'` (zero Import/Export).
 * Also stores real HermitCloud visual preferences consumed by PhotosTimelinePage.
 */

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

export type SettingsTab = 'profile' | 'appearance' | 'agents';
export type TimelineZoomPref = 'days' | 'months' | 'years';

export interface AppearancePrefs {
  defaultZoom: TimelineZoomPref;
  compactGrid: boolean;
  showMemories: boolean;
}

interface SettingsContextValue {
  activeTab: SettingsTab;
  setActiveTab: (tab: SettingsTab) => void;
  prefs: AppearancePrefs;
  updatePrefs: (patch: Partial<AppearancePrefs>) => void;
}

const TAB_STORAGE_KEY = 'hc_settings_tab';
const ZOOM_KEY = 'hc_default_zoom';
const COMPACT_KEY = 'hc_compact_grid';
const MEMORIES_KEY = 'hc_show_memories';

const SettingsContext = createContext<SettingsContextValue | null>(null);

function readSavedTab(): SettingsTab {
  try {
    const raw = sessionStorage.getItem(TAB_STORAGE_KEY);
    if (raw === 'profile' || raw === 'appearance' || raw === 'agents') return raw;
  } catch {
    // Ignore storage restriction
  }
  return 'profile';
}

function readSavedPrefs(): AppearancePrefs {
  try {
    const rawZoom = localStorage.getItem(ZOOM_KEY);
    const defaultZoom: TimelineZoomPref =
      rawZoom === 'days' || rawZoom === 'months' || rawZoom === 'years' ? rawZoom : 'days';
    const compactGrid = localStorage.getItem(COMPACT_KEY) === 'true';
    const showMemories = localStorage.getItem(MEMORIES_KEY) !== 'false';
    return { defaultZoom, compactGrid, showMemories };
  } catch {
    return { defaultZoom: 'days', compactGrid: false, showMemories: true };
  }
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [activeTab, setActiveTabState] = useState<SettingsTab>(() => readSavedTab());
  const [prefs, setPrefs] = useState<AppearancePrefs>(() => readSavedPrefs());

  const setActiveTab = useCallback((tab: SettingsTab) => {
    setActiveTabState(tab);
    try {
      sessionStorage.setItem(TAB_STORAGE_KEY, tab);
    } catch {
      // Ignore
    }
  }, []);

  const updatePrefs = useCallback((patch: Partial<AppearancePrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(ZOOM_KEY, next.defaultZoom);
        localStorage.setItem(COMPACT_KEY, String(next.compactGrid));
        localStorage.setItem(MEMORIES_KEY, String(next.showMemories));
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({ activeTab, setActiveTab, prefs, updatePrefs }),
    [activeTab, setActiveTab, prefs, updatePrefs],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
