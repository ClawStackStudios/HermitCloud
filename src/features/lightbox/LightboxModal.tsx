/**
 * Full-Screen Zero-Knowledge Lightbox (`LightboxModal.tsx`)
 *
 * Uses native `<dialog>` (`showModal()`) with keyboard navigation:
 * - `ArrowLeft` / `ArrowRight`: Previous / Next asset
 * - `f`: Toggle Favorite
 * - `i`: Toggle EXIF & Layer-2 Tag Info Drawer
 * - `Escape`: Close Lightbox
 */

import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Info,
  Loader2,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  type PrivateAssetMeta,
  decryptPrivateMeta,
  decryptWholeStream,
  deriveAssetSubkey,
  unwrapAssetFek,
} from '../../lib/crypto/assetCrypto.js';
import type { ShellKey } from '../../lib/crypto/shellCryption.js';
import { type AssetRecord, fetchBinaryAuth, restApi } from '../../services/api/restAdapter.js';
import { formatBytes } from '../shell/PhotosShell.js';
import { ExifInfoDrawer } from './ExifInfoDrawer.js';

interface LightboxModalProps {
  assets: AssetRecord[];
  activeIndex: number | null;
  shellKey: ShellKey;
  onClose: () => void;
  onSelectIndex: (idx: number) => void;
  onAssetMutated: () => void;
  onRequestShare: (asset: AssetRecord) => void;
}

export function LightboxModal({
  assets,
  activeIndex,
  shellKey,
  onClose,
  onSelectIndex,
  onAssetMutated,
  onRequestShare,
}: LightboxModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  const asset = activeIndex !== null ? assets[activeIndex] ?? null : null;

  const [fullMediaUrl, setFullMediaUrl] = useState<string | null>(null);
  const [loadingFull, setLoadingFull] = useState(false);
  const [privMeta, setPrivMeta] = useState<PrivateAssetMeta | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (asset && !dialog.open) dialog.showModal();
    else if (!asset && dialog.open) dialog.close();
  }, [asset]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onDialogClose = () => onClose();
    dialog.addEventListener('close', onDialogClose);
    return () => dialog.removeEventListener('close', onDialogClose);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    let activeUrl: string | null = null;

    setFullMediaUrl(null);
    setPrivMeta(null);

    if (!asset || !asset.wrappedFek || !asset.origBlobId) return;

    const loadFull = async () => {
      setLoadingFull(true);
      try {
        const fek = await unwrapAssetFek(asset.wrappedFek!, shellKey, asset.id);
        if (asset.privateExif) {
          const m = await decryptPrivateMeta(asset.privateExif, fek, asset.id);
          if (!cancelled) setPrivMeta(m);
        }

        const encOrig = await fetchBinaryAuth(`/api/assets/${asset.id}/original`);
        const origSubkey = await deriveAssetSubkey(fek, asset.id, 'orig');
        const plainBytes = await decryptWholeStream(encOrig, origSubkey, asset.origBlobId!);
        if (cancelled) return;

        const copy = new Uint8Array(plainBytes.byteLength);
        copy.set(plainBytes);
        const blob = new Blob([copy.buffer], { type: asset.mimeType || 'image/jpeg' });
        activeUrl = URL.createObjectURL(blob);
        setFullMediaUrl(activeUrl);
      } catch {
        // Fallback state shown
      } finally {
        if (!cancelled) setLoadingFull(false);
      }
    };

    void loadFull();
    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [asset, shellKey]);

  const toggleFavorite = useCallback(async () => {
    if (!asset) return;
    await restApi.patchAsset(asset.id, { isFavorite: !asset.isFavorite });
    onAssetMutated();
  }, [asset, onAssetMutated]);

  useEffect(() => {
    if (activeIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft' && activeIndex > 0) onSelectIndex(activeIndex - 1);
      else if (e.key === 'ArrowRight' && activeIndex < assets.length - 1) onSelectIndex(activeIndex + 1);
      else if (e.key === 'i' || e.key === 'I') setInfoOpen((v) => !v);
      else if (e.key === 'f' || e.key === 'F') void toggleFavorite();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, assets.length, onSelectIndex, toggleFavorite]);

  if (!asset || activeIndex === null) return null;

  const handleDownloadPlaintext = () => {
    if (!fullMediaUrl) return;
    const a = document.createElement('a');
    a.href = fullMediaUrl;
    a.download = asset.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="m-0 h-dvh max-h-none w-dvw max-w-none bg-slate-950/95 p-0 text-slate-100"
    >
      <div className="flex h-full flex-col lg:flex-row">
        <div className="relative flex min-h-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-slate-800/70 px-4 py-3">
            <div className="min-w-0">
              <h1 id={titleId} className="truncate text-sm font-semibold text-white">
                {asset.fileName}
              </h1>
              <p className="font-mono text-[11px] text-slate-400">
                {asset.capturedYear}-{String(asset.capturedMonth).padStart(2, '0')}-
                {String(asset.capturedDay).padStart(2, '0')} · {asset.width}×{asset.height} ·{' '}
                {formatBytes(asset.sizeBytes)}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void toggleFavorite()}
                aria-label="Toggle favorite"
                title="Favorite (F)"
                className={`rounded-lg p-2 transition ${
                  asset.isFavorite ? 'bg-rose-500/20 text-rose-400' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Heart className={`h-4 w-4 ${asset.isFavorite ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onRequestShare(asset)}
                aria-label="Share zero-knowledge link"
                title="Share Link"
                className="rounded-lg p-2 text-slate-300 transition hover:bg-slate-800"
              >
                <Share2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!fullMediaUrl}
                onClick={handleDownloadPlaintext}
                aria-label="Download decrypted original"
                title="Download Original"
                className="rounded-lg p-2 text-slate-300 transition hover:bg-slate-800 disabled:opacity-40"
              >
                <Download className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  await restApi.patchAsset(asset.id, { archived: !asset.archivedAt });
                  onAssetMutated();
                }}
                aria-label="Toggle archive"
                title={asset.archivedAt ? 'Unarchive' : 'Archive'}
                className="rounded-lg p-2 text-slate-300 transition hover:bg-slate-800"
              >
                <Archive className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  await restApi.deleteAsset(asset.id, false);
                  onAssetMutated();
                  dialogRef.current?.close();
                }}
                aria-label="Move to trash"
                title="Move to Trash"
                className="rounded-lg p-2 text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setInfoOpen((o) => !o)}
                aria-label="Toggle EXIF details drawer"
                title="Details (I)"
                className={`rounded-lg p-2 transition ${
                  infoOpen ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Info className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                aria-label="Close lightbox"
                className="rounded-lg p-2 text-slate-300 transition hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </header>

          <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
            {activeIndex > 0 && (
              <button
                type="button"
                onClick={() => onSelectIndex(activeIndex - 1)}
                aria-label="Previous photo"
                className="absolute left-4 z-10 rounded-full border border-slate-700 bg-slate-900/85 p-2.5 text-white transition hover:bg-slate-800"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}

            {loadingFull && (
              <div className="flex flex-col items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
                <span>Decrypting HC01 stream in browser…</span>
              </div>
            )}

            {fullMediaUrl && asset.mediaKind === 'video' && (
              <video
                src={fullMediaUrl}
                controls
                autoPlay
                className="max-h-full max-w-full rounded-lg shadow-2xl"
              />
            )}

            {fullMediaUrl && asset.mediaKind === 'image' && (
              <img
                src={fullMediaUrl}
                alt={asset.fileName}
                className="max-h-full max-w-full object-contain shadow-2xl"
              />
            )}

            {activeIndex < assets.length - 1 && (
              <button
                type="button"
                onClick={() => onSelectIndex(activeIndex + 1)}
                aria-label="Next photo"
                className="absolute right-4 z-10 rounded-full border border-slate-700 bg-slate-900/85 p-2.5 text-white transition hover:bg-slate-800"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {infoOpen && <ExifInfoDrawer asset={asset} privMeta={privMeta} onAssetMutated={onAssetMutated} />}
      </div>
    </dialog>
  );
}
