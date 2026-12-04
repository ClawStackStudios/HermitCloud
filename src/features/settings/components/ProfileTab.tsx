/**
 * Profile Settings Tab (`ProfileTab.tsx`)
 *
 * Transposed from ClawChives `ProfileSettings.tsx` & adapted to HermitCloud:
 * - Persists Display Name & Avatar (PNG/JPEG/WebP resized <= 256 KB) via `PATCH /api/auth/profile`
 * - Configures in-memory Retract inactivity auto-lock timer
 * - Displays Account Information + confirmation-gated in-memory Identity JSON re-download
 */

import { Clock, Download, Loader2, Save, ShieldCheck, Trash2, Upload, User, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../../components/ui/ModalDialog.js';
import { useAuth } from '../../../context/AuthContext.js';
import { buildIdentityFile, downloadIdentityFile, identityFileName } from '../../../lib/identityFile.js';
import { formatBytes } from '../../shell/PhotosShell.js';

const ALLOWED_AVATAR_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_AVATAR_BYTES = 256 * 1024;

async function encodeAvatarFile(file: File): Promise<string> {
  if (!ALLOWED_AVATAR_MIMES.has(file.type)) {
    throw new Error('Please choose a PNG, JPEG, or WebP image (SVG is not allowed).');
  }

  // If already small enough, encode directly; otherwise scale cleanly to 256x256 JPEG/WebP
  if (file.size <= MAX_AVATAR_BYTES) {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });
  }

  const bitmap = await createImageBitmap(file);
  try {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    const minSide = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - minSide) / 2;
    const sy = (bitmap.height - minSide) / 2;
    ctx.drawImage(bitmap, sx, sy, minSide, minSide, 0, 0, size, size);

    const dataUrl = canvas.toDataURL('image/webp', 0.85);
    return dataUrl.startsWith('data:image/webp') ? dataUrl : canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    bitmap.close();
  }
}

export function ProfileTab() {
  const { user, huKey, retractMinutes, setRetractMinutes, updateProfile } = useAuth();

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [avatar, setAvatar] = useState(user?.avatarData ?? '');
  const [trashRetentionDays, setTrashRetentionDays] = useState<30 | 60 | 90>(user?.trashRetentionDays ?? 30);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDownloadOpen, setConfirmDownloadOpen] = useState(false);

  useEffect(() => {
    setDisplayName(user?.displayName ?? '');
    setAvatar(user?.avatarData ?? '');
    setTrashRetentionDays(user?.trashRetentionDays ?? 30);
  }, [user?.displayName, user?.avatarData, user?.trashRetentionDays]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusMsg(null);
    try {
      const encoded = await encodeAvatarFile(file);
      setAvatar(encoded);
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Invalid avatar image',
      });
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setStatusMsg(null);
    try {
      await updateProfile({
        displayName: displayName.trim(),
        avatarData: avatar,
        trashRetentionDays,
      });
      setStatusMsg({ kind: 'ok', text: 'Profile updated successfully!' });
      window.setTimeout(() => setStatusMsg(null), 3000);
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to update profile',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmedDownload = () => {
    if (!user || !huKey) return;
    const identity = buildIdentityFile({
      username: user.username,
      uuid: user.uuid,
      token: huKey,
    });
    downloadIdentityFile(identity);
  };

  return (
    <div className="space-y-6">
      {/* Profile Settings Card */}
      <section className="rounded-xl border-2 border-cyan-500/30 bg-white shadow-sm transition-colors dark:border-cyan-500/50 dark:bg-slate-900">
        <div className="border-b border-slate-200 p-6 dark:border-slate-800">
          <h2 className="mb-1.5 text-lg font-semibold leading-none tracking-tight text-cyan-600 dark:text-cyan-400">
            Profile Settings
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage your sovereign habitat identity and auto-lock preferences
          </p>
        </div>

        <div className="space-y-6 p-6">
          {/* Avatar Section */}
          <div className="flex flex-col items-start gap-6 md:flex-row">
            <div className="group relative">
              <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-cyan-600 bg-gradient-to-br from-cyan-500 to-blue-600 shadow-lg transition-transform group-hover:scale-105">
                {avatar ? (
                  <img src={avatar} alt="Owner avatar" className="h-full w-full object-cover" />
                ) : (
                  <User className="h-12 w-12 text-white" />
                )}
              </div>
              {avatar && (
                <button
                  type="button"
                  onClick={() => setAvatar('')}
                  aria-label="Remove avatar"
                  className="absolute -top-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-red-500 text-white shadow-md transition-all hover:bg-red-600 active:scale-90"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="w-full flex-1 space-y-2">
              <label htmlFor="hc-avatar-upload" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                Avatar Image
              </label>
              <div className="flex gap-2">
                <input
                  id="hc-avatar-upload"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleAvatarChange(e)}
                  className="flex h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 transition-all file:mr-3 file:rounded-md file:border-0 file:bg-cyan-600 file:px-2.5 file:py-0.5 file:text-xs file:font-semibold file:text-white hover:file:bg-cyan-700 focus:border-transparent focus:ring-2 focus:ring-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <div className="flex items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                  <Upload className="h-4 w-4" />
                </div>
              </div>
              <p className="text-xs font-medium italic text-slate-500 dark:text-slate-400">
                PNG, JPEG, or WebP (automatically cropped to 256×256 if larger than 256 KB)
              </p>
            </div>
          </div>

          {/* Handle + Display Name */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <label htmlFor="hc-profile-username" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                Username
              </label>
              <input
                id="hc-profile-username"
                type="text"
                value={user?.username ?? ''}
                readOnly
                className="mt-1.5 flex h-10 w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400"
              />
              <p className="mt-1.5 text-xs font-medium italic text-slate-500 dark:text-slate-400">
                Your unique handle in the reef (cannot be changed after setup)
              </p>
            </div>

            <div>
              <label htmlFor="hc-profile-displayname" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                Display Name
              </label>
              <input
                id="hc-profile-displayname"
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="How your vault greets you"
                className="mt-1.5 flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:border-transparent focus:ring-2 focus:ring-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          {/* Retract Inactivity Auto-Lock */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Clock className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                  Retract (Auto-Lock Inactivity Timer)
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Purges in-memory <code className="font-mono text-cyan-700 dark:text-cyan-400">ShellKey</code> and
                  revokes all decrypted thumbnail Blob URLs when idle.
                </p>
              </div>
              <select
                value={String(retractMinutes)}
                onChange={(e) => setRetractMinutes(Number.parseInt(e.target.value, 10))}
                aria-label="Inactivity auto-lock duration"
                className="h-10 shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="15">15 Minutes</option>
                <option value="30">30 Minutes (Default)</option>
                <option value="60">1 Hour</option>
                <option value="0">Never (Manual Retract)</option>
              </select>
            </div>
          </div>

          {/* Trash Bin Retention Period */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Trash2 className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                  Trash Bin Retention Period
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Deleted server copies stay recoverable in Trash before automatic permanent removal. Device photos are never deleted.
                </p>
              </div>
              <select
                value={String(trashRetentionDays)}
                onChange={(e) => {
                  const v = Number.parseInt(e.target.value, 10);
                  if (v === 30 || v === 60 || v === 90) setTrashRetentionDays(v);
                }}
                aria-label="Trash bin retention period"
                className="h-10 shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="30">30 Days (Default)</option>
                <option value="60">60 Days</option>
                <option value="90">90 Days</option>
              </select>
            </div>
          </div>

          {/* Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="min-h-[20px]">
              {statusMsg && (
                <span
                  className={`text-sm font-bold ${
                    statusMsg.kind === 'ok'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {statusMsg.text}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving}
              className="inline-flex items-center justify-center rounded-xl bg-cyan-700 px-6 py-2.5 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-cyan-600/20 transition-all hover:bg-cyan-800 active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-400"
            >
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {isSaving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
      </section>

      {/* Account Information Card */}
      <section className="overflow-hidden rounded-xl border-2 border-cyan-500/30 bg-white shadow-sm transition-colors dark:border-cyan-500/50 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/60 p-6 dark:border-slate-800 dark:bg-slate-800/30">
          <h2 className="text-lg font-semibold text-cyan-600 dark:text-cyan-400">Account Information</h2>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            Zero-Knowledge Active
          </span>
        </div>

        <div className="space-y-4 p-6 text-sm font-medium">
          <div className="flex items-center justify-between border-b border-slate-100 py-2 dark:border-slate-800/60">
            <span className="text-slate-600 dark:text-slate-400">Account Type</span>
            <span className="font-bold text-slate-900 dark:text-slate-100">Personal Habitat</span>
          </div>
          <div className="flex items-center justify-between border-b border-slate-100 py-2 dark:border-slate-800/60">
            <span className="text-slate-600 dark:text-slate-400">Storage Engine</span>
            <span className="font-bold text-slate-900 dark:text-slate-100">Local (ShellCryption©™ · HC-STREAM-v1)</span>
          </div>
          <div className="flex items-center justify-between border-b border-slate-100 py-2 dark:border-slate-800/60">
            <span className="text-slate-600 dark:text-slate-400">Machine Learning</span>
            <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
              DISABLED (0 Models)
            </span>
          </div>
          <div className="flex items-center justify-between border-b border-slate-100 py-2 dark:border-slate-800/60">
            <span className="text-slate-600 dark:text-slate-400">Storage Usage</span>
            <span className="font-mono text-xs font-bold text-cyan-700 dark:text-cyan-300">
              {formatBytes(user?.usedBytes ?? 0)} / {formatBytes(user?.quotaBytes ?? 0)}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 dark:border-slate-800/60">
            <span className="text-slate-600 dark:text-slate-400">Owner UUID</span>
            <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {user?.uuid || 'N/A'}
            </span>
          </div>

          <div className="pt-3">
            <button
              type="button"
              onClick={() => setConfirmDownloadOpen(true)}
              disabled={!huKey || !user}
              className="inline-flex w-full items-center justify-center gap-3 rounded-xl border-2 border-cyan-500/50 px-4 py-3 font-bold text-cyan-700 transition-all hover:bg-cyan-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:text-cyan-400 dark:hover:bg-cyan-900/20"
            >
              <Download className="h-4 w-4" />
              Download Identity Key ({user ? identityFileName(user.username) : 'identity.json'})
            </button>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={confirmDownloadOpen}
        title="Export Your Root Identity JSON?"
        description="This exports your plaintext hu- ClawKey directly from active browser memory (it is never stored in sessionStorage or on the server). Store the downloaded file safely — anyone with this JSON can decrypt your photos."
        confirmLabel="Download Identity JSON"
        onCancel={() => setConfirmDownloadOpen(false)}
        onConfirm={handleConfirmedDownload}
      />
    </div>
  );
}
