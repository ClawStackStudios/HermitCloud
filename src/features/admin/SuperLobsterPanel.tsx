/**
 * SuperLobster Root Control-Plane Panel (`SuperLobsterPanel.tsx`)
 *
 * URL-only operator console (`/superlobster`, `/super-lobster`, `/admin`),
 * styled in HermitCloud Ocean Cyan + Warm Amber Reef Modernist tokens.
 */

import { Activity, ArchiveRestore, Lock, ScrollText, Shield, SlidersHorizontal, Users } from 'lucide-react';
import { useState } from 'react';
import { ThemeToggle } from '../../context/ThemeContext.js';
import { SuperLobsterAudit } from './SuperLobsterAudit.js';
import { SuperLobsterBackups } from './SuperLobsterBackups.js';
import { SuperLobsterProvider, useSuperLobster } from './SuperLobsterContext.js';
import { SuperLobsterLogin } from './SuperLobsterLogin.js';
import { SuperLobsterSettings } from './SuperLobsterSettings.js';
import { SuperLobsterStatus } from './SuperLobsterStatus.js';
import { SuperLobsterUsers } from './SuperLobsterUsers.js';
import { TlsManagementTab } from './TlsManagementTab.js';

type AdminTab = 'status' | 'users' | 'transport' | 'settings' | 'backups' | 'audit';

const TABS: Array<{ id: AdminTab; label: string; icon: typeof Activity }> = [
  { id: 'status', label: 'Status', icon: Activity },
  { id: 'users', label: 'Lobsters', icon: Users },
  { id: 'transport', label: 'Transport', icon: Shield },
  { id: 'settings', label: 'Settings', icon: SlidersHorizontal },
  { id: 'backups', label: 'Backups', icon: ArchiveRestore },
  { id: 'audit', label: 'Audit', icon: ScrollText },
];

function SuperLobsterInner() {
  const { checking, authenticated, logout } = useSuperLobster();
  const [activeTab, setActiveTab] = useState<AdminTab>('status');

  if (checking) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-[#0f1419] dark:text-slate-400">
        Inspecting SuperLobster control-plane gate…
      </div>
    );
  }

  if (!authenticated) {
    return <SuperLobsterLogin />;
  }

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 transition-colors dark:bg-[#0f1419] dark:text-[#faf8f6]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-amber-500 text-lg shadow-sm">
              🦞
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-base font-bold text-slate-900 dark:text-white">
                  HermitCloud · SuperLobster
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Reef Online
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Sovereign Control Plane · Zero-Knowledge Operator Boundary
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-amber-500/60 hover:text-amber-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-amber-400/60 dark:hover:text-amber-300"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock Shell
            </button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-5 pb-2.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-gradient-to-r from-cyan-600 to-amber-500 text-white shadow-sm dark:from-cyan-400 dark:to-amber-400 dark:text-slate-950'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-7">
        {activeTab === 'status' && <SuperLobsterStatus />}
        {activeTab === 'users' && <SuperLobsterUsers />}
        {activeTab === 'transport' && <TlsManagementTab />}
        {activeTab === 'settings' && <SuperLobsterSettings />}
        {activeTab === 'backups' && <SuperLobsterBackups />}
        {activeTab === 'audit' && <SuperLobsterAudit />}
      </main>
    </div>
  );
}

export function SuperLobsterPage() {
  return (
    <SuperLobsterProvider>
      <SuperLobsterInner />
    </SuperLobsterProvider>
  );
}
