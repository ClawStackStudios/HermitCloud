/**
 * Authenticated Sovereign Photos Workspace Shell (`PhotosShell.tsx`)
 *
 * Dual-mode ClawStack shell transposed from ClawChives & PinchPad:
 * - Collapsible `w-64` sidebar that morphs cleanly between Photos Mode and Settings Mode
 * - Pinned bottom utility rail (`Settings` / `Back to Photos`, `Claw Out`, version footer)
 * - Circular-reveal `ThemeToggle` pill in top header
 * - Full-window drag-and-drop file/folder + Google Takeout ingestion handler
 */

import {
  ArrowLeft,
  Lock,
  LogOut,
  Menu,
  Search,
  Settings,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.js';
import { useSettings } from '../../context/SettingsContext.js';
import { ThemeToggle } from '../../context/ThemeContext.js';
import { type IngestionJobItem, ingestDroppedFiles } from '../../services/api/photoIngestionService.js';
import { type TimelineHierarchyResponse, restApi } from '../../services/api/restAdapter.js';
import { IngestionDock } from './IngestionDock.js';
import { SidebarNav } from './SidebarNav.js';

interface ShellContextValue {
  hierarchy: TimelineHierarchyResponse | null;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  refreshTrigger: number;
  bumpRefresh: () => void;
  triggerUploadFiles: (files: File[]) => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

export function usePhotosShell(): ShellContextValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error('usePhotosShell must be used inside PhotosShell');
  return ctx;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function PhotosShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, huKey, shellKey, refreshProfile, retractVault } = useAuth();
  const { activeTab, setActiveTab } = useSettings();

  const settingsMode = location.pathname === '/settings';

  const [hierarchy, setHierarchy] = useState<TimelineHierarchyResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [uploadItems, setUploadItems] = useState<IngestionJobItem[]>([]);
  const [windowDragging, setWindowDragging] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const bumpRefresh = useCallback(() => {
    setRefreshTrigger((n) => n + 1);
  }, []);

  useEffect(() => {
    restApi
      .getTimelineHierarchy()
      .then((h) => setHierarchy(h))
      .catch(() => {});
  }, [refreshTrigger]);

  const triggerUploadFiles = useCallback(
    (files: File[]) => {
      if (!files.length || !huKey || !user || !shellKey) return;
      void ingestDroppedFiles({
        files,
        huKey,
        ownerUuid: user.uuid,
        shellKey,
        onQueueUpdate: setUploadItems,
        onAssetUploaded: () => {
          bumpRefresh();
          void refreshProfile();
        },
      });
    },
    [huKey, user, shellKey, bumpRefresh, refreshProfile],
  );

  const handleClawOut = useCallback(async () => {
    await retractVault();
    navigate('/login', { replace: true });
  }, [retractVault, navigate]);

  const closeMobileSidebar = useCallback(() => {
    if (window.innerWidth < 1024) setSidebarOpen(false);
  }, []);

  const usedBytes = user?.usedBytes ?? hierarchy?.summary.totalBytes ?? 0;
  const quotaBytes = user?.quotaBytes ?? 1;
  const quotaPct = Math.min(100, (usedBytes / Math.max(1, quotaBytes)) * 100);

  return (
    <ShellContext.Provider
      value={{
        hierarchy,
        searchQuery,
        setSearchQuery,
        refreshTrigger,
        bumpRefresh,
        triggerUploadFiles,
      }}
    >
      <div
        onDragEnter={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            dragDepthRef.current += 1;
            setWindowDragging(true);
          }
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault();
        }}
        onDragLeave={() => {
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setWindowDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          dragDepthRef.current = 0;
          setWindowDragging(false);
          const dropped = Array.from(e.dataTransfer.files ?? []);
          if (dropped.length > 0) triggerUploadFiles(dropped);
        }}
        className="flex h-dvh bg-slate-50 text-slate-900 transition-colors dark:bg-[#0f1419] dark:text-[#faf8f6]"
      >
        {windowDragging && (
          <div className="pointer-events-none fixed inset-3 z-50 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-cyan-500 bg-white/90 backdrop-blur-sm dark:border-cyan-400 dark:bg-slate-950/85">
            <Upload className="h-12 w-12 text-cyan-600 dark:text-cyan-400" />
            <p className="mt-3 font-display text-xl font-bold text-slate-900 dark:text-white">
              Drop Photos, Videos, or Google Takeout Sidecars
            </p>
            <p className="mt-1 text-xs text-cyan-700 dark:text-cyan-200">
              Client-side EXIF + 360px WebP + AES-GCM-256 chunked encryption
            </p>
          </div>
        )}

        {/* Mobile drawer backdrop */}
        {sidebarOpen && (
          <div
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-[2px] lg:hidden"
          />
        )}

        {/* Dual-Mode ClawStack Sidebar (w-64) */}
        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white transition-transform duration-300 ease-in-out dark:border-slate-800 dark:bg-slate-900 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {/* Brand Header */}
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
            <Link to="/photos" onClick={closeMobileSidebar} className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-amber-500 text-base shadow-sm">
                🐚
              </span>
              <div className="leading-tight">
                <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                  HermitCloud
                </span>
                <span className="block font-mono text-[10px] font-medium text-cyan-700 dark:text-cyan-400">
                  {settingsMode ? 'Settings Mode' : 'ClawStack Studios©™'}
                </span>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close sidebar"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Scrollable Nav Body */}
          <div className="hc-scroll flex min-h-0 flex-1 flex-col gap-4 p-3">
            <SidebarNav
              settingsMode={settingsMode}
              activeSettingsTab={activeTab}
              onSettingsTabChange={setActiveTab}
              hierarchy={hierarchy}
              onItemSelect={closeMobileSidebar}
            />

            {/* Owner & Quota Card (Photos Mode only) */}
            {!settingsMode && (
              <div className="mt-auto rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-cyan-600 bg-gradient-to-br from-cyan-500 to-blue-600 text-white">
                    {user?.avatarData ? (
                      <img src={user.avatarData} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <UserIcon className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {user?.displayName || `@${user?.username}`}
                    </div>
                    <div className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                      ZK Sealed · @{user?.username}
                    </div>
                  </div>
                </div>
                <div className="mt-3 h-1.5 w-full overflow-clip rounded-full bg-slate-200 dark:bg-slate-800">
                  <div className="h-full bg-cyan-500 dark:bg-cyan-400" style={{ width: `${quotaPct}%` }} />
                </div>
                <div className="mt-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}
                </div>
              </div>
            )}
          </div>

          {/* Pinned Bottom Utility Rail */}
          <div className="shrink-0 space-y-1.5 border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            {settingsMode ? (
              <button
                type="button"
                onClick={() => {
                  navigate('/photos');
                  closeMobileSidebar();
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-700 transition-all hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Photos
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  navigate('/settings');
                  closeMobileSidebar();
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-cyan-700 transition-all hover:bg-cyan-50 dark:text-cyan-400 dark:hover:bg-cyan-900/20"
              >
                <Settings className="h-4 w-4" />
                Settings
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleClawOut()}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-red-600 transition-all hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20"
            >
              <LogOut className="h-4 w-4" />
              Claw Out
            </button>

            <div className="pt-1 text-center font-mono text-[10px] tracking-widest text-slate-400 dark:text-slate-600">
              VERSION 0.1.0
            </div>
          </div>
        </aside>

        {/* Main Content Column (shifts right on desktop when sidebar is open) */}
        <div
          className={`flex min-w-0 flex-1 flex-col transition-[padding-left] duration-300 ease-in-out ${
            sidebarOpen ? 'lg:pl-64' : 'lg:pl-0'
          }`}
        >
          <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur-md sm:px-6 dark:border-slate-800 dark:bg-slate-900/90">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen((o) => !o)}
                aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
                className="rounded-xl p-2 text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Menu className="h-5 w-5" />
              </button>

              {settingsMode ? (
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Settings className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                  <span>Vault Settings</span>
                </div>
              ) : (
                <div className="relative max-w-md flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter filename, camera (e.g. Ricoh), or #tag…"
                    aria-label="Filter photos by filename, camera, or tag"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-10 text-xs text-slate-900 placeholder-slate-400 transition focus:border-cyan-500 focus:bg-white focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder-slate-500 dark:focus:border-cyan-400 dark:focus:bg-slate-950"
                  />
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <ThemeToggle />

              {!settingsMode && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,.json"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files ?? []);
                      if (picked.length > 0) triggerUploadFiles(picked);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-cyan-700 sm:text-sm dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
                  >
                    <Upload className="h-4 w-4" />
                    <span className="hidden sm:inline">Upload</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => void handleClawOut()}
                title="Retract (Lock Vault & Zeroize Memory Keys)"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-amber-500/50 hover:text-amber-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-500/50 dark:hover:text-amber-300"
              >
                <Lock className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Retract</span>
              </button>
            </div>
          </header>

          <main className="hc-scroll relative min-w-0 flex-1">
            <Outlet />
          </main>
        </div>

        <IngestionDock items={uploadItems} onDismiss={() => setUploadItems([])} />
      </div>
    </ShellContext.Provider>
  );
}
