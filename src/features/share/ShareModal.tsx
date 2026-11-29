/**
 * Zero-Knowledge Fragment-Key Share Link Creator (`ShareModal.tsx`)
 *
 * Re-wraps each target asset's 32-byte `FEK` under a fresh `ShareKey` derived
 * from an ephemeral `ShareSecret`. `ShareSecret` is placed ONLY in the URL
 * `#fragment` (`/s/<token>#<ShareSecret>`) so the server never learns it.
 * Defaults `includeExif = false` so GPS coordinates are stripped on share unless
 * explicitly opted in.
 */

import { Link2, ShieldCheck } from 'lucide-react';
import React, { useState } from 'react';
import { ModalDialog } from '../../components/ui/ModalDialog.js';
import { SecretField } from '../../components/ui/SecretField.js';
import {
  decryptPrivateMeta,
  deriveShareKey,
  encryptSanitizedShareMeta,
  unwrapAssetFek,
  wrapFekForShare,
} from '../../lib/crypto/assetCrypto.js';
import { generateShareSecret } from '../../lib/crypto/keyGen.js';
import type { ShellKey } from '../../lib/crypto/shellCryption.js';
import { type AssetRecord, restApi } from '../../services/api/restAdapter.js';

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  kind: 'asset' | 'album';
  targetId: string;
  defaultTitle: string;
  assets: AssetRecord[];
  shellKey: ShellKey;
}

export function ShareModal({
  open,
  onClose,
  kind,
  targetId,
  defaultTitle,
  assets,
  shellKey,
}: ShareModalProps) {
  const [titlePublic, setTitlePublic] = useState(defaultTitle);
  const [includeExif, setIncludeExif] = useState(false);
  const [expiresHours, setExpiresHours] = useState<string>('168'); // 7 days default
  const [busy, setBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    setShareUrl(null);
    setError(null);
    setBusy(false);
    onClose();
  };

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (assets.length === 0) return;
    setBusy(true);
    setError(null);

    try {
      const reserved = await restApi.reserveShareToken();
      const shareSecret = generateShareSecret();
      const shareKey = await deriveShareKey(shareSecret, reserved.token);

      const items: Array<{ assetId: string; shareWrappedFek: string; shareSanitizedMeta: string }> = [];
      for (const asset of assets) {
        if (!asset.wrappedFek) continue;
        const fek = await unwrapAssetFek(asset.wrappedFek, shellKey, asset.id);
        const privMeta = asset.privateExif
          ? await decryptPrivateMeta(asset.privateExif, fek, asset.id)
          : {};
        const shareWrappedFek = await wrapFekForShare(fek, shareKey, reserved.shareId, asset.id);
        const shareSanitizedMeta = await encryptSanitizedShareMeta(
          privMeta,
          shareKey,
          reserved.shareId,
          asset.id,
          includeExif,
        );
        items.push({ assetId: asset.id, shareWrappedFek, shareSanitizedMeta });
      }

      const parsedHours = expiresHours === 'never' ? null : Number.parseInt(expiresHours, 10);
      await restApi.createShare({
        shareId: reserved.shareId,
        token: reserved.token,
        kind,
        targetId,
        titlePublic: titlePublic.trim() || defaultTitle,
        includeExif,
        expiresInHours: parsedHours,
        items,
      });

      const fullUrl = `${window.location.origin}/s/${reserved.token}#${shareSecret}`;
      setShareUrl(fullUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create share link');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={handleClose} title="Create Zero-Knowledge Share Link">
      {shareUrl ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-50 p-3.5 text-xs text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              Link ready! The decryption secret after <code className="font-mono">#</code> stays in the recipient&apos;s
              browser and is never sent to this server.
            </span>
          </div>

          <SecretField value={shareUrl} label="Shareable #Fragment URL" />

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleCreateShare} className="space-y-4 text-sm">
          <div>
            <label htmlFor="share-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Public Title ({assets.length} {assets.length === 1 ? 'item' : 'items'})
            </label>
            <input
              id="share-title"
              type="text"
              value={titlePublic}
              onChange={(e) => setTitlePublic(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400"
            />
          </div>

          <div>
            <label htmlFor="share-exp" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Link Expiration
            </label>
            <select
              id="share-exp"
              value={expiresHours}
              onChange={(e) => setExpiresHours(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400"
            >
              <option value="24">24 Hours</option>
              <option value="168">7 Days</option>
              <option value="720">30 Days</option>
              <option value="never">Never (Until Revoked)</option>
            </select>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300">
            <input
              type="checkbox"
              checked={includeExif}
              onChange={(e) => setIncludeExif(e.target.checked)}
              className="mt-0.5 accent-cyan-600 dark:accent-cyan-400"
            />
            <span>
              <strong>Include GPS & Camera EXIF</strong> (Leave unchecked to strip location coordinates and camera serial
              data from shared items).
            </span>
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700 disabled:opacity-50 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
            >
              <Link2 className="h-4 w-4" />
              {busy ? 'Wrapping FEKs…' : 'Mint Share Link'}
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}
