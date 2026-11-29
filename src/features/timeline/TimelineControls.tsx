/**
 * Timeline Batch Action Bar, Memories Strip & Empty Dropzone (`TimelineControls.tsx`)
 */

import { Archive, FolderPlus, Heart, RotateCcw, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { DecryptedThumb } from '../../components/media/DecryptedThumb.js';
import type { ShellKey } from '../../lib/crypto/shellCryption.js';
import type { AssetRecord } from '../../services/api/restAdapter.js';

interface BatchSelectionBarProps {
  selectedCount: number;
  view: 'library' | 'favorites' | 'archive' | 'trash';
  onClear: () => void;
  onBatchAction: (action: string) => void;
  onOpenAlbumPicker: () => void;
}

export function BatchSelectionBar({
  selectedCount,
  view,
  onClear,
  onBatchAction,
  onOpenAlbumPicker,
}: BatchSelectionBarProps) {
  if (selectedCount === 0) return null;

  return (
    <div className="sticky top-3 z-20 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-cyan-500/40 bg-white/95 px-4 py-2.5 shadow-xl backdrop-blur-md dark:bg-slate-900/95">
      <div className="flex items-center gap-2.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selection"
          className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
        <span>{selectedCount} selected</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {view === 'trash' ? (
          <button
            type="button"
            onClick={() => onBatchAction('restore')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 font-medium text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Restore
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onBatchAction('favorite')}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Heart className="h-3.5 w-3.5 text-rose-500 dark:text-rose-400" /> Favorite
            </button>
            <button
              type="button"
              onClick={onOpenAlbumPicker}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FolderPlus className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" /> Album
            </button>
            <button
              type="button"
              onClick={() => onBatchAction(view === 'archive' ? 'unarchive' : 'archive')}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Archive className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
              {view === 'archive' ? 'Unarchive' : 'Archive'}
            </button>
            <button
              type="button"
              onClick={() => onBatchAction('trash')}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-3 py-1.5 text-rose-700 hover:bg-rose-500/25 dark:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" /> Trash
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function MemoriesCarousel({
  memories,
  shellKey,
  onOpenAsset,
}: {
  memories: AssetRecord[];
  shellKey: ShellKey;
  onOpenAsset: (asset: AssetRecord) => void;
}) {
  if (memories.length === 0) return null;

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800/80 dark:bg-slate-900/50">
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-300">
        <Sparkles className="h-4 w-4" />
        On This Calendar Day in Past Years
      </div>
      <div className="flex gap-3 overflow-x-auto pb-1">
        {memories.slice(0, 8).map((m) => (
          <div key={m.id} className="h-36 shrink-0">
            <DecryptedThumb asset={m} shellKey={shellKey} onOpen={onOpenAsset} className="h-full" />
          </div>
        ))}
      </div>
    </section>
  );
}

export function TimelineEmptyState({
  view,
  title,
  onFilesPicked,
}: {
  view: 'library' | 'favorites' | 'archive' | 'trash';
  title?: string;
  onFilesPicked: (files: File[]) => void;
}) {
  return (
    <div className="mt-16 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-slate-300 bg-white/70 px-6 py-20 text-center dark:border-slate-800 dark:bg-slate-900/30">
      <Upload className="h-10 w-10 text-cyan-600 dark:text-cyan-400" />
      <h2 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-white">
        {view === 'library' ? 'Your Sovereign Timeline Is Ready' : `No items in ${title ?? view}`}
      </h2>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        {view === 'library'
          ? 'Drag and drop photos, videos, or Google Takeout folders anywhere in this window. Everything is encrypted in your browser before touching disk.'
          : 'Items matching this view will appear here organized chronologically.'}
      </p>
      {view === 'library' && (
        <label className="mt-5 cursor-pointer rounded-xl bg-cyan-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300">
          Choose Photos & Videos
          <input
            type="file"
            multiple
            accept="image/*,video/*,.json"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) onFilesPicked(files);
              e.target.value = '';
            }}
            className="hidden"
          />
        </label>
      )}
    </div>
  );
}
