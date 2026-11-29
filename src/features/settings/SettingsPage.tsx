/**
 * ClawStack Tabbed Settings Shell (`SettingsPage.tsx`)
 *
 * Driven by `SettingsContext.activeTab` (synchronized with the dual-mode
 * Settings Sidebar). Strictly scoped to the 3 essential ClawStack tabs:
 * `profile` | `appearance` | `agents` (Lobster Keys).
 */

import { useSettings } from '../../context/SettingsContext.js';
import { AppearanceTab } from './components/AppearanceTab.js';
import { LobsterKeysTab } from './components/LobsterKeysTab.js';
import { ProfileTab } from './components/ProfileTab.js';

export function SettingsPage() {
  const { activeTab } = useSettings();

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-8 sm:py-8">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage your HermitCloud habitat identity, visual polarity, and scoped agent access
        </p>
      </div>

      {activeTab === 'profile' && <ProfileTab />}
      {activeTab === 'appearance' && <AppearanceTab />}
      {activeTab === 'agents' && <LobsterKeysTab />}
    </div>
  );
}
