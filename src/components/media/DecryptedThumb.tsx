/**
 * Viewport-Lazy Zero-Knowledge Thumbnail Tile (`DecryptedThumb.tsx`)
 *
 * 1. Observes intersection (`rootMargin: '320px'`) before fetching ciphertext bytes.
 * 2. Unwraps `FEK` + `privateExif` to paint an immediate Layer-1 `thumbHash` blurred SVG.
 * 3. Fetches `/api/assets/:id/thumb`, decrypts `HC01` stream, and caches via `globalThumbnailCache`
 *    so scrolling back and forth is instantaneous without leaking `Blob` URLs.
 */

import { Check, Heart, Play } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { globalThumbnailCache } from '../../lib/cache/thumbnailUrlCache.js';
import {
  decryptPrivateMeta,
  decryptWholeStream,
  deriveAssetSubkey,
  unwrapAssetFek,
} from '../../lib/crypto/assetCrypto.js';
import type { ShellKey } from '../../lib/crypto/shellCryption.js';
import { decodeThumbHashToSvgDataUrl } from '../../lib/media/thumbHash.js';
import { type AssetRecord, fetchBinaryAuth } from '../../services/api/restAdapter.js';

interface DecryptedThumbProps {
  asset: AssetRecord;
  shellKey: ShellKey;
  selected?: boolean;
  selectionMode?: boolean;
  onSelectToggle?: (assetId: string, shiftKey: boolean) => void;
  onOpen: (asset: AssetRecord) => void;
  style?: React.CSSProperties;
  className?: string;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function DecryptedThumb({
  asset,
  shellKey,
  selected = false,
  selectionMode = false,
  onSelectToggle,
  onOpen,
  style,
  className = '',
}: DecryptedThumbProps) {
  const tileRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string | null>(() => globalThumbnailCache.peek(asset.id) ?? null);
  const [placeholderUrl, setPlaceholderUrl] = useState<string | null>(null);

  useEffect(() => {
    const el = tileRef.current;
    if (!el || thumbUrl) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '360px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [thumbUrl]);

  useEffect(() => {
    let cancelled = false;
    if (!inView || !asset.wrappedFek || !asset.thumbBlobId) return;

    const load = async () => {
      try {
        const fek = await unwrapAssetFek(asset.wrappedFek!, shellKey, asset.id);
        if (asset.privateExif && !placeholderUrl) {
          const meta = await decryptPrivateMeta(asset.privateExif, fek, asset.id);
          if (!cancelled && meta.thumbHash) {
            setPlaceholderUrl(decodeThumbHashToSvgDataUrl(meta.thumbHash));
          }
        }

        const url = await globalThumbnailCache.getOrLoad(asset.id, async () => {
          const encBytes = await fetchBinaryAuth(`/api/assets/${asset.id}/thumb`);
          const thumbSubkey = await deriveAssetSubkey(fek, asset.id, 'thumb');
          const plainBytes = await decryptWholeStream(encBytes, thumbSubkey, asset.thumbBlobId!);
          const copy = new Uint8Array(plainBytes.byteLength);
          copy.set(plainBytes);
          return new Blob([copy.buffer], { type: 'image/webp' });
        });

        if (!cancelled) setThumbUrl(url);
      } catch {
        // Leave subtle placeholder if decrypt fails
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [inView, asset.id, asset.wrappedFek, asset.privateExif, asset.thumbBlobId, shellKey, placeholderUrl]);

  return (
    <div
      ref={tileRef}
      style={{
        aspectRatio: `${asset.width} / ${asset.height}`,
        ...style,
      }}
      className={`group relative overflow-clip rounded-lg bg-slate-200 ring-1 transition dark:bg-slate-900 ${
        selected
          ? 'ring-2 ring-cyan-500 scale-[0.98] dark:ring-cyan-400'
          : 'ring-slate-200 hover:ring-slate-400 dark:ring-slate-800/80 dark:hover:ring-slate-600'
      } ${className}`}
    >
      <button
        type="button"
        onClick={(e) => {
          if (selectionMode || e.shiftKey) {
            onSelectToggle?.(asset.id, e.shiftKey);
          } else {
            onOpen(asset);
          }
        }}
        aria-label={`Open ${asset.fileName}`}
        className="block h-full w-full cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        {placeholderUrl && !thumbUrl && (
          <img
            src={placeholderUrl}
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover"
          />
        )}
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={asset.fileName}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="h-full w-full animate-pulse bg-slate-300/70 dark:bg-slate-800/60" />
        )}
      </button>

      {onSelectToggle && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectToggle(asset.id, e.shiftKey);
          }}
          aria-label={selected ? `Deselect ${asset.fileName}` : `Select ${asset.fileName}`}
          className={`absolute top-2 left-2 flex h-6 w-6 items-center justify-center rounded-full border transition ${
            selected
              ? 'border-cyan-400 bg-cyan-400 text-slate-950 opacity-100'
              : 'border-white/70 bg-slate-950/50 text-transparent opacity-0 group-hover:opacity-100 focus:opacity-100'
          }`}
        >
          <Check className="h-3.5 w-3.5 stroke-[3]" />
        </button>
      )}

      {asset.isFavorite && (
        <div className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-slate-950/65 p-1 text-rose-400">
          <Heart className="h-3.5 w-3.5 fill-current" />
        </div>
      )}

      {asset.mediaKind === 'video' && (
        <div className="pointer-events-none absolute top-2 right-2 flex items-center gap-1 rounded-md bg-slate-950/75 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-100">
          <Play className="h-3 w-3 fill-current" />
          {asset.durationMs > 0 ? formatDuration(asset.durationMs) : 'VIDEO'}
        </div>
      )}
    </div>
  );
}
