/**
 * Chronological Google Photos / Immich Timeline (`PhotosTimelinePage.tsx`)
 *
 * Pure deterministic calendar storage (`Years -> Months -> Days`) with ZERO ML.
 */

import { Calendar, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DecryptedThumb } from '../../components/media/DecryptedThumb.js';
import { ConfirmDialog, ModalDialog } from '../../components/ui/ModalDialog.js';
import { useAuth } from '../../context/AuthContext.js';
import { useSettings } from '../../context/SettingsContext.js';
import { type AlbumRecord, type AssetRecord, restApi } from '../../services/api/restAdapter.js';
import { LightboxModal } from '../lightbox/LightboxModal.js';
import { ShareModal } from '../share/ShareModal.js';
import { usePhotosShell } from '../shell/PhotosShell.js';
import { TimeScrubber } from './TimeScrubber.js';
import { BatchSelectionBar, MemoriesCarousel, TimelineEmptyState } from './TimelineControls.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

type ZoomLevel = 'days' | 'months' | 'years';

interface PhotosTimelinePageProps {
  view?: 'library' | 'favorites' | 'archive' | 'trash';
  title?: string;
}

export function PhotosTimelinePage({ view = 'library', title }: PhotosTimelinePageProps) {
  const { shellKey, refreshProfile } = useAuth();
  const { prefs } = useSettings();
  const { hierarchy, searchQuery, refreshTrigger, bumpRefresh, triggerUploadFiles } = usePhotosShell();

  const [zoom, setZoom] = useState<ZoomLevel>(prefs.defaultZoom);
  const [filterYear, setFilterYear] = useState<number | undefined>(undefined);
  const [filterMonth, setFilterMonth] = useState<number | undefined>(undefined);

  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [memories, setMemories] = useState<AssetRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [shareTarget, setShareTarget] = useState<AssetRecord | null>(null);
  const [albumPickerOpen, setAlbumPickerOpen] = useState(false);
  const [albums, setAlbums] = useState<AlbumRecord[]>([]);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);

  useEffect(() => {
    setZoom(prefs.defaultZoom);
  }, [prefs.defaultZoom]);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await restApi.listAssets({
        view,
        year: filterYear,
        month: filterMonth,
        q: searchQuery || undefined,
        limit: 1200,
      });
      setAssets(res.assets);
      if (view === 'library' && prefs.showMemories && !filterYear && !searchQuery) {
        const mem = await restApi.getMemories();
        setMemories(mem.assets);
      } else {
        setMemories([]);
      }
    } finally {
      setLoading(false);
    }
  }, [view, filterYear, filterMonth, searchQuery, prefs.showMemories]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets, refreshTrigger]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [view, filterYear, filterMonth]);

  const toggleSelect = useCallback((assetId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  }, []);

  const dayGroups = useMemo(() => {
    const groups: Array<{ key: string; label: string; year: number; month: number; items: AssetRecord[] }> = [];
    const map = new Map<string, (typeof groups)[number]>();

    for (const a of assets) {
      const key =
        zoom === 'years'
          ? `${a.capturedYear}`
          : zoom === 'months'
            ? `${a.capturedYear}-${String(a.capturedMonth).padStart(2, '0')}`
            : `${a.capturedYear}-${String(a.capturedMonth).padStart(2, '0')}-${String(a.capturedDay).padStart(2, '0')}`;

      let g = map.get(key);
      if (!g) {
        const label =
          zoom === 'years'
            ? `${a.capturedYear}`
            : zoom === 'months'
              ? `${MONTH_NAMES[a.capturedMonth - 1]} ${a.capturedYear}`
              : new Date(Date.UTC(a.capturedYear, a.capturedMonth - 1, a.capturedDay)).toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  timeZone: 'UTC',
                });
        g = { key, label, year: a.capturedYear, month: a.capturedMonth, items: [] };
        map.set(key, g);
        groups.push(g);
      }
      g.items.push(a);
    }
    return groups;
  }, [assets, zoom]);

  const assetIndexMap = useMemo(() => {
    const m = new Map<string, number>();
    assets.forEach((a, idx) => m.set(a.id, idx));
    return m;
  }, [assets]);

  const runBatch = async (action: string) => {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    await restApi.batchAssets(ids, action);
    setSelectedIds(new Set());
    bumpRefresh();
  };

  const openAlbumPicker = async () => {
    const res = await restApi.listAlbums();
    setAlbums(res.albums);
    setAlbumPickerOpen(true);
  };

  if (!shellKey) return null;

  const baseRowHeight = zoom === 'years' ? 130 : zoom === 'months' ? 165 : 210;
  const targetRowHeight = prefs.compactGrid ? Math.round(baseRowHeight * 0.78) : baseRowHeight;

  return (
    <div className="flex min-h-full">
      <div className="min-w-0 flex-1 px-4 py-6 sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{title ?? 'Photos'}</h1>
            {(filterYear || filterMonth) && (
              <button
                type="button"
                onClick={() => {
                  setFilterYear(undefined);
                  setFilterMonth(undefined);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/40 bg-cyan-50 px-3 py-1 font-mono text-xs text-cyan-700 hover:bg-cyan-100 dark:bg-cyan-500/10 dark:text-cyan-300 dark:hover:bg-cyan-500/20"
              >
                <Calendar className="h-3 w-3" />
                {filterMonth ? `${MONTH_NAMES[filterMonth - 1]} ` : ''}
                {filterYear}
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {view === 'trash' && assets.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmEmptyTrash(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Empty Trash ({assets.length})
              </button>
            )}

            {view === 'library' && (
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
                {(['days', 'months', 'years'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setZoom(lvl)}
                    className={`rounded-lg px-3 py-1 font-medium capitalize transition ${
                      zoom === lvl
                        ? 'bg-cyan-100 text-cyan-900 shadow-xs dark:bg-slate-800 dark:text-cyan-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <BatchSelectionBar
          selectedCount={selectedIds.size}
          view={view}
          onClear={() => setSelectedIds(new Set())}
          onBatchAction={(action) => void runBatch(action)}
          onOpenAlbumPicker={() => void openAlbumPicker()}
        />

        {prefs.showMemories && (
          <MemoriesCarousel
            memories={memories}
            shellKey={shellKey}
            onOpenAsset={(clicked) => setLightboxIdx(assetIndexMap.get(clicked.id) ?? 0)}
          />
        )}

        {loading && assets.length === 0 ? (
          <div className="py-24 text-center text-sm text-slate-500">Loading encrypted timeline…</div>
        ) : assets.length === 0 ? (
          <TimelineEmptyState view={view} title={title} onFilesPicked={triggerUploadFiles} />
        ) : (
          <div className={prefs.compactGrid ? 'mt-5 space-y-5' : 'mt-6 space-y-8'}>
            {dayGroups.map((group) => (
              <section key={group.key} id={`bucket-${group.year}-${group.month}`}>
                <div className="mb-2.5 flex items-baseline justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      if (zoom === 'years') {
                        setFilterYear(group.year);
                        setZoom('months');
                      } else if (zoom === 'months') {
                        setFilterYear(group.year);
                        setFilterMonth(group.month);
                        setZoom('days');
                      }
                    }}
                    className="font-display text-sm font-semibold text-slate-800 hover:text-cyan-700 sm:text-base dark:text-slate-200 dark:hover:text-cyan-300"
                  >
                    {group.label}
                  </button>
                  <span className="font-mono text-[11px] text-slate-500">{group.items.length}</span>
                </div>

                <div
                  className={`flex flex-wrap ${prefs.compactGrid ? 'gap-1' : 'gap-1.5'} after:flex-[999_1_auto] after:content-['']`}
                >
                  {group.items.map((item) => {
                    const ratio = Math.max(0.45, Math.min(2.6, item.width / Math.max(1, item.height)));
                    const basisPx = Math.round(targetRowHeight * ratio);
                    return (
                      <DecryptedThumb
                        key={item.id}
                        asset={item}
                        shellKey={shellKey}
                        selected={selectedIds.has(item.id)}
                        selectionMode={selectedIds.size > 0}
                        onSelectToggle={(id) => toggleSelect(id)}
                        onOpen={(clicked) => setLightboxIdx(assetIndexMap.get(clicked.id) ?? 0)}
                        style={{
                          flexGrow: ratio,
                          flexBasis: `${basisPx}px`,
                          maxHeight: `${Math.round(targetRowHeight * 1.45)}px`,
                        }}
                      />
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {view === 'library' && hierarchy && (
        <TimeScrubber
          years={hierarchy.years}
          activeYear={filterYear ?? null}
          onJump={(yr, mo) => {
            setFilterYear(yr);
            setFilterMonth(mo);
            if (mo) setZoom('days');
          }}
        />
      )}

      <LightboxModal
        assets={assets}
        activeIndex={lightboxIdx}
        shellKey={shellKey}
        onClose={() => setLightboxIdx(null)}
        onSelectIndex={setLightboxIdx}
        onAssetMutated={() => {
          void loadAssets();
          bumpRefresh();
        }}
        onRequestShare={(asset) => setShareTarget(asset)}
      />

      {shareTarget && (
        <ShareModal
          open={Boolean(shareTarget)}
          onClose={() => setShareTarget(null)}
          kind="asset"
          targetId={shareTarget.id}
          defaultTitle={shareTarget.fileName}
          assets={[shareTarget]}
          shellKey={shellKey}
        />
      )}

      <ModalDialog
        open={albumPickerOpen}
        onClose={() => setAlbumPickerOpen(false)}
        title="Add Selected Photos to Album"
      >
        {albums.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No albums yet — create one in the Albums tab first.
          </p>
        ) : (
          <div className="space-y-2">
            {albums.map((al) => (
              <button
                key={al.id}
                type="button"
                onClick={async () => {
                  await restApi.addAssetsToAlbum(al.id, Array.from(selectedIds));
                  setAlbumPickerOpen(false);
                  setSelectedIds(new Set());
                }}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left text-sm text-slate-900 hover:border-cyan-500/50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-cyan-500/40"
              >
                <span className="font-medium">{al.title}</span>
                <span className="font-mono text-xs text-slate-500">{al.assetCount} items</span>
              </button>
            ))}
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={confirmEmptyTrash}
        title="Permanently Empty Trash?"
        description="This permanently deletes all trashed metadata rows and unlinks their encrypted ciphertext blobs from disk. This action cannot be undone."
        confirmLabel="Delete Forever"
        destructive
        onCancel={() => setConfirmEmptyTrash(false)}
        onConfirm={async () => {
          await restApi.emptyTrash();
          bumpRefresh();
          void refreshProfile();
        }}
      />
    </div>
  );
}
