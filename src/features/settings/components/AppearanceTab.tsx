/**
 * Appearance Settings Tab (`AppearanceTab.tsx`)
 *
 * Transposed from ClawChives `AppearanceSettings.tsx`:
 * - 3-card Light / Dark / Auto theme selector triggering the 500ms circular reveal
 * - Wired HermitCloud timeline preferences (`Default Zoom`, `Compact Grid`, `Memories`)
 */

import { Calendar, CalendarDays, CalendarRange, Monitor, Moon, Palette, Sun } from 'lucide-react';
import React, { useState } from 'react';
import { type TimelineZoomPref, useSettings } from '../../../context/SettingsContext.js';
import { type ThemeMode, useTheme } from '../../../context/ThemeContext.js';

export function AppearanceTab() {
  const { theme, systemTheme, setTheme } = useTheme();
  const { prefs, updatePrefs } = useSettings();
  const [showToast, setShowToast] = useState(false);

  const handleThemePick = (next: ThemeMode, e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX || rect.left + rect.width / 2;
    const y = e.clientY || rect.top + rect.height / 2;
    void setTheme(next, x, y);
  };

  const handleApplyNotice = () => {
    setShowToast(true);
    window.setTimeout(() => setShowToast(false), 2600);
  };

  const zoomOptions: Array<{ id: TimelineZoomPref; label: string; desc: string; icon: typeof Calendar }> = [
    { id: 'days', label: 'Days', desc: 'Daily rows', icon: CalendarDays },
    { id: 'months', label: 'Months', desc: 'Monthly overview', icon: CalendarRange },
    { id: 'years', label: 'Years', desc: 'Year archive', icon: Calendar },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border-2 border-cyan-500/30 bg-white shadow-sm transition-colors dark:border-cyan-500/50 dark:bg-slate-900">
        <div className="border-b border-slate-200 p-6 dark:border-slate-800">
          <h2 className="mb-1.5 text-lg font-semibold leading-none tracking-tight text-cyan-600 dark:text-cyan-400">
            Appearance Settings
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Customize how HermitCloud looks and flows across your photo library
          </p>
        </div>

        <div className="space-y-6 p-6">
          {/* Theme Selector (Circular View Transition Reveal) */}
          <div>
            <div className="mb-3 block text-sm font-semibold text-slate-900 dark:text-white">Theme</div>
            <div className="grid grid-cols-3 gap-3">
              <button
                type="button"
                onClick={(e) => handleThemePick('light', e)}
                aria-pressed={theme === 'light'}
                className={`flex flex-col items-center gap-2 rounded-lg border-2 p-4 transition-all ${
                  theme === 'light'
                    ? 'border-cyan-600 bg-cyan-50 text-cyan-900 dark:bg-cyan-950/30 dark:text-cyan-100'
                    : 'border-slate-200 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:text-slate-200 dark:hover:border-slate-700'
                }`}
              >
                <Sun className="h-6 w-6 text-amber-500" />
                <span className="text-sm font-medium">Light</span>
              </button>

              <button
                type="button"
                onClick={(e) => handleThemePick('dark', e)}
                aria-pressed={theme === 'dark'}
                className={`flex flex-col items-center gap-2 rounded-lg border-2 p-4 transition-all ${
                  theme === 'dark'
                    ? 'border-cyan-600 bg-cyan-50 text-cyan-900 dark:bg-cyan-950/30 dark:text-cyan-100'
                    : 'border-slate-200 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:text-slate-200 dark:hover:border-slate-700'
                }`}
              >
                <Moon className="h-6 w-6 text-cyan-600 dark:text-cyan-400" />
                <span className="text-sm font-medium">Dark</span>
              </button>

              <button
                type="button"
                onClick={(e) => handleThemePick('auto', e)}
                aria-pressed={theme === 'auto'}
                className={`flex flex-col items-center gap-2 rounded-lg border-2 p-4 transition-all ${
                  theme === 'auto'
                    ? 'border-cyan-600 bg-cyan-50 text-cyan-900 dark:bg-cyan-950/30 dark:text-cyan-100'
                    : 'border-slate-200 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:text-slate-200 dark:hover:border-slate-700'
                }`}
              >
                <Monitor className="h-6 w-6 text-slate-700 dark:text-slate-300" />
                <span className="text-sm font-medium">Auto</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">OS: {systemTheme}</span>
              </button>
            </div>
          </div>

          {/* Default Chronological Zoom */}
          <div>
            <div className="mb-3 block text-sm font-semibold text-slate-900 dark:text-white">
              Default Timeline Zoom
            </div>
            <div className="grid grid-cols-3 gap-3">
              {zoomOptions.map((opt) => {
                const Icon = opt.icon;
                const active = prefs.defaultZoom === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updatePrefs({ defaultZoom: opt.id })}
                    aria-pressed={active}
                    className={`flex flex-col items-center gap-1.5 rounded-lg border-2 p-4 transition-all ${
                      active
                        ? 'border-cyan-600 bg-cyan-50 text-cyan-900 dark:bg-cyan-950/30 dark:text-cyan-100'
                        : 'border-slate-200 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:text-slate-200 dark:hover:border-slate-700'
                    }`}
                  >
                    <Icon className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
                    <span className="text-sm font-medium">{opt.label}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Toggle Switches */}
          <div className="space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-white">Compact Photo Grid</div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tighter row heights and gaps to fit more memories per screen
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.compactGrid}
                aria-label="Toggle compact photo grid"
                onClick={() => updatePrefs({ compactGrid: !prefs.compactGrid })}
                className={`relative h-6 w-12 shrink-0 rounded-full transition-colors ${
                  prefs.compactGrid ? 'bg-cyan-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${
                    prefs.compactGrid ? 'left-7' : 'left-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-white">
                  Show &ldquo;On This Day&rdquo; Memories
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Display deterministic past-year calendar photos at the top of your timeline (zero ML)
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.showMemories}
                aria-label="Toggle On This Day memories carousel"
                onClick={() => updatePrefs({ showMemories: !prefs.showMemories })}
                className={`relative h-6 w-12 shrink-0 rounded-full transition-colors ${
                  prefs.showMemories ? 'bg-cyan-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${
                    prefs.showMemories ? 'left-7' : 'left-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Confirm Button & Toast */}
          <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
            <button
              type="button"
              onClick={handleApplyNotice}
              className="inline-flex w-full items-center justify-center gap-3 rounded-xl bg-cyan-700 px-6 py-3 font-bold text-white shadow-lg shadow-cyan-600/20 transition-all hover:bg-cyan-800 active:scale-[0.99]"
            >
              <Palette className="h-4 w-4" />
              Save Appearance Preferences
            </button>

            {showToast && (
              <div className="mt-4 rounded-lg bg-cyan-600 p-3 text-center text-sm font-bold text-white shadow-sm">
                Appearance settings saved! 🐚
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
