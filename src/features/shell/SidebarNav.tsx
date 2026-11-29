/**
 * Dual-Mode ClawStack Sidebar Navigation (`SidebarNav.tsx`)
 *
 * Transposed from ClawChives & PinchPad:
 * - Photos Mode: chronological vault navigation with live item count badges
 * - Settings Mode: strictly scoped 3-tab navigation (`Profile`, `Appearance`, `Lobster Keys`)
 */

import {
  Archive,
  Compass,
  FolderHeart,
  Heart,
  Image as ImageIcon,
  Palette,
  Share2,
  Shield,
  Trash2,
  User,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { SettingsTab } from '../../context/SettingsContext.js';
import type { TimelineHierarchyResponse } from '../../services/api/restAdapter.js';

interface SidebarNavProps {
  settingsMode: boolean;
  activeSettingsTab: SettingsTab;
  onSettingsTabChange: (tab: SettingsTab) => void;
  hierarchy: TimelineHierarchyResponse | null;
  onItemSelect?: () => void;
}

const SETTINGS_ITEMS: Array<{ id: SettingsTab; label: string; icon: typeof User }> = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'agents', label: 'Lobster Keys', icon: Shield },
];

export function SidebarNav({
  settingsMode,
  activeSettingsTab,
  onSettingsTabChange,
  hierarchy,
  onItemSelect,
}: SidebarNavProps) {
  if (settingsMode) {
    return (
      <nav aria-label="Settings sections" className="space-y-1.5">
        <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Configuration
        </div>
        {SETTINGS_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeSettingsTab === id;
          const isAgentTab = id === 'agents';
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSettingsTabChange(id);
                onItemSelect?.();
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold transition-all ${
                isActive
                  ? isAgentTab
                    ? 'bg-amber-100 text-amber-900 shadow-sm dark:bg-amber-900/30 dark:text-amber-300'
                    : 'bg-cyan-100 text-cyan-900 shadow-sm dark:bg-cyan-900/30 dark:text-cyan-300'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    );
  }

  const navItems = [
    {
      to: '/photos',
      label: 'Photos',
      icon: ImageIcon,
      badge: hierarchy?.summary.libraryCount,
      activeClass: 'bg-cyan-100 text-cyan-900 shadow-sm dark:bg-cyan-900/30 dark:text-cyan-300',
      activeBadgeClass: 'bg-cyan-200 text-cyan-900 dark:bg-cyan-800 dark:text-cyan-100',
    },
    {
      to: '/explore',
      label: 'Explore',
      icon: Compass,
      badge: undefined,
      activeClass: 'bg-sky-100 text-sky-900 shadow-sm dark:bg-sky-900/30 dark:text-sky-300',
      activeBadgeClass: 'bg-sky-200 text-sky-900 dark:bg-sky-800 dark:text-sky-100',
    },
    {
      to: '/albums',
      label: 'Albums',
      icon: FolderHeart,
      badge: undefined,
      activeClass: 'bg-indigo-100 text-indigo-900 shadow-sm dark:bg-indigo-900/30 dark:text-indigo-300',
      activeBadgeClass: 'bg-indigo-200 text-indigo-900 dark:bg-indigo-800 dark:text-indigo-100',
    },
    {
      to: '/sharing',
      label: 'Sharing',
      icon: Share2,
      badge: undefined,
      activeClass: 'bg-emerald-100 text-emerald-900 shadow-sm dark:bg-emerald-900/30 dark:text-emerald-300',
      activeBadgeClass: 'bg-emerald-200 text-emerald-900 dark:bg-emerald-800 dark:text-emerald-100',
    },
    {
      to: '/favorites',
      label: 'Favorites',
      icon: Heart,
      badge: hierarchy?.summary.favoritesCount,
      activeClass: 'bg-rose-100 text-rose-900 shadow-sm dark:bg-rose-900/30 dark:text-rose-300',
      activeBadgeClass: 'bg-rose-200 text-rose-900 dark:bg-rose-800 dark:text-rose-100',
    },
    {
      to: '/archive',
      label: 'Archive',
      icon: Archive,
      badge: hierarchy?.summary.archiveCount,
      activeClass: 'bg-teal-100 text-teal-900 shadow-sm dark:bg-teal-900/30 dark:text-teal-300',
      activeBadgeClass: 'bg-teal-200 text-teal-900 dark:bg-teal-800 dark:text-teal-100',
    },
    {
      to: '/trash',
      label: 'Trash',
      icon: Trash2,
      badge: hierarchy?.summary.trashCount,
      activeClass: 'bg-amber-100 text-amber-900 shadow-sm dark:bg-amber-900/30 dark:text-amber-300',
      activeBadgeClass: 'bg-amber-200 text-amber-900 dark:bg-amber-800 dark:text-amber-100',
    },
  ];

  return (
    <nav aria-label="Vault navigation" className="space-y-1.5">
      {navItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          onClick={onItemSelect}
          className={({ isActive }) =>
            `flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-bold transition-all ${
              isActive
                ? item.activeClass
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className="flex items-center gap-3">
                <item.icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-xs font-bold transition-colors ${
                    isActive
                      ? item.activeBadgeClass
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
