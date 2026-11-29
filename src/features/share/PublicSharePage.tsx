/**
 * Standalone Unauthenticated Public Share Viewer (`PublicSharePage.tsx`)
 *
 * Reads the `#ShareSecret` from `window.location.hash` strictly in browser memory,
 * derives `ShareKey`, unwraps each item's `FEK`, and decrypts thumbnails & full
 * media streams without any account login or server key disclosure.
 */

import { Download, Loader2, Lock, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ThemeToggle } from '../../context/ThemeContext.js';
import {
  decryptSanitizedShareMeta,
  decryptWholeStream,
  deriveAssetSubkey,
  deriveShareKey,
  unwrapFekFromShare,
} from '../../lib/crypto/assetCrypto.js';
import { decodeThumbHashToSvgDataUrl } from '../../lib/media/thumbHash.js';
import { restApi } from '../../services/api/restAdapter.js';

interface DecryptedPublicItem {
  assetId: string;
  mediaKind: 'image' | 'video';
  width: number;
  height: number;
  mimeType: string;
  origBlobId: string;
  fek: Uint8Array;
  thumbUrl: string;
  placeholderUrl: string | null;
}

export function PublicSharePage() {
  const { token } = useParams<{ token: string }>();
  const [title, setTitle] = useState('Shared Memories');
  const [items, setItems] = useState<DecryptedPublicItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeItem, setActiveItem] = useState<DecryptedPublicItem | null>(null);
  const [activeOrigUrl, setActiveOrigUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];

    const load = async () => {
      if (!token) return;
      const secret = window.location.hash.replace(/^#/, '').trim();
      if (!secret) {
        setError('Missing #ShareSecret in URL fragment. Ask the sender for the complete link including "#...".');
        setLoading(false);
        return;
      }

      try {
        const res = await restApi.getPublicShare(token);
        if (cancelled) return;
        setTitle(res.share.titlePublic);
        const shareKey = await deriveShareKey(secret, token);

        const resolved: DecryptedPublicItem[] = [];
        for (const it of res.items) {
          const fek = await unwrapFekFromShare(it.shareWrappedFek, shareKey, res.share.id, it.assetId);
          const meta = await decryptSanitizedShareMeta(
            it.shareSanitizedMeta,
            shareKey,
            res.share.id,
            it.assetId,
          );

          const thumbRes = await fetch(`/api/public/shares/${token}/items/${it.assetId}/thumb`);
          const encThumb = new Uint8Array(await thumbRes.arrayBuffer());
          const thumbSubkey = await deriveAssetSubkey(fek, it.assetId, 'thumb');
          const plainThumb = await decryptWholeStream(encThumb, thumbSubkey, it.thumbBlobId);
          const copy = new Uint8Array(plainThumb.byteLength);
          copy.set(plainThumb);
          const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'image/webp' }));
          createdUrls.push(url);

          resolved.push({
            assetId: it.assetId,
            mediaKind: it.mediaKind,
            width: it.width,
            height: it.height,
            mimeType: it.mimeType,
            origBlobId: it.origBlobId,
            fek,
            thumbUrl: url,
            placeholderUrl: decodeThumbHashToSvgDataUrl(meta.thumbHash),
          });
        }

        if (!cancelled) setItems(resolved);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to open or decrypt shared link (invalid secret, revoked, or expired).',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    let currentUrl: string | null = null;
    setActiveOrigUrl(null);

    if (!activeItem || !token) return;

    const loadOrig = async () => {
      const res = await fetch(`/api/public/shares/${token}/items/${activeItem.assetId}/original`);
      const encBytes = new Uint8Array(await res.arrayBuffer());
      const origSubkey = await deriveAssetSubkey(activeItem.fek, activeItem.assetId, 'orig');
      const plainBytes = await decryptWholeStream(encBytes, origSubkey, activeItem.origBlobId);
      if (cancelled) return;
      const copy = new Uint8Array(plainBytes.byteLength);
      copy.set(plainBytes);
      currentUrl = URL.createObjectURL(new Blob([copy.buffer], { type: activeItem.mimeType }));
      setActiveOrigUrl(currentUrl);
    };

    void loadOrig();
    return () => {
      cancelled = true;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [activeItem, token]);

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 transition-colors dark:bg-[#0f1419] dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white/90 px-6 py-4 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-xl">🐚</span>
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">{title}</h1>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="h-3 w-3" /> Decrypted in Browser via #Fragment Key
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link to="/" className="text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200">
              Powered by HermitCloud
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="h-7 w-7 animate-spin text-cyan-600 dark:text-cyan-400" />
            <span className="mt-3">Unwrapping shared FEKs & decrypting thumbnails…</span>
          </div>
        ) : error ? (
          <div className="mx-auto max-w-md rounded-2xl border border-rose-500/40 bg-rose-50 p-6 text-center dark:bg-rose-500/10">
            <Lock className="mx-auto h-8 w-8 text-rose-500 dark:text-rose-400" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-white">
              Cannot Unseal Share
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-rose-700 dark:text-rose-200">{error}</p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 after:flex-[999_1_auto] after:content-['']">
            {items.map((it) => {
              const ratio = Math.max(0.5, Math.min(2.4, it.width / Math.max(1, it.height)));
              return (
                <button
                  key={it.assetId}
                  type="button"
                  onClick={() => setActiveItem(it)}
                  style={{
                    aspectRatio: `${it.width} / ${it.height}`,
                    flexGrow: ratio,
                    flexBasis: `${Math.round(210 * ratio)}px`,
                    maxHeight: '290px',
                  }}
                  className="overflow-clip rounded-xl bg-slate-200 ring-1 ring-slate-200 transition hover:ring-cyan-500 dark:bg-slate-900 dark:ring-slate-800 dark:hover:ring-cyan-400"
                >
                  <img src={it.thumbUrl} alt="" className="h-full w-full object-cover" />
                </button>
              );
            })}
          </div>
        )}
      </main>

      {activeItem && (
        <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 p-4">
          <div className="flex items-center justify-end gap-2 pb-3">
            {activeOrigUrl && (
              <a
                href={activeOrigUrl}
                download={`hermitcloud-${activeItem.assetId.slice(0, 8)}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-3.5 py-2 text-xs font-semibold text-slate-950"
              >
                <Download className="h-3.5 w-3.5" /> Download Original
              </a>
            )}
            <button
              type="button"
              onClick={() => setActiveItem(null)}
              aria-label="Close preview"
              className="rounded-xl bg-slate-800 p-2 text-slate-200 hover:bg-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center">
            {!activeOrigUrl ? (
              <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
            ) : activeItem.mediaKind === 'video' ? (
              <video src={activeOrigUrl} controls autoPlay className="max-h-full max-w-full rounded-lg" />
            ) : (
              <img src={activeOrigUrl} alt="" className="max-h-full max-w-full object-contain" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
