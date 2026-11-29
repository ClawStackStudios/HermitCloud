/**
 * SuperLobster Sovereign Users & Single-Use Invites Tab (`SuperLobsterUsers.tsx`)
 */

import { Check, Copy, Link2, Trash2, UserPlus, Users, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { formatBytes, useSuperLobster } from './SuperLobsterContext.js';

interface AdminUserRow {
  uuid: string;
  username: string;
  quotaBytes: number;
  createdAt: string;
  assetCount: number;
  bytesUsed: number;
  trashedCount: number;
  albumCount: number;
  lobsterKeyCount: number;
}

interface UsersResponse {
  users: AdminUserRow[];
  summary: {
    totalUsers: number;
    totalAssets: number;
    totalBytesUsed: number;
  };
}

interface InviteRow {
  id: string;
  label: string;
  createdAt: string;
  expiresAt: string;
}

export function SuperLobsterUsers() {
  const { adminFetch } = useSuperLobster();
  const [data, setData] = useState<UsersResponse | null>(null);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [inviteLabel, setInviteLabel] = useState('');
  const [inviteHours, setInviteHours] = useState(72);
  const [mintedInviteUrl, setMintedInviteUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [minting, setMinting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminUserRow | null>(null);
  const [confirmInput, setConfirmInput] = useState('');
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, iRes] = await Promise.all([
        adminFetch<UsersResponse>('/api/admin/users'),
        adminFetch<InviteRow[]>('/api/admin/invites'),
      ]);
      setData(uRes);
      setInvites(iRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load user directory');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleMintInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setMinting(true);
    setError(null);
    try {
      const res = await adminFetch<{ inviteToken: string }>('/api/admin/invites', {
        method: 'POST',
        body: JSON.stringify({ label: inviteLabel.trim(), ttlHours: inviteHours }),
      });
      const url = `${window.location.origin}/setup?invite=${encodeURIComponent(res.inviteToken)}`;
      setMintedInviteUrl(url);
      setInviteLabel('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate invite link');
    } finally {
      setMinting(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!mintedInviteUrl) return;
    try {
      await navigator.clipboard.writeText(mintedInviteUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleRevokeInvite = async (id: string) => {
    try {
      await adminFetch(`/api/admin/invites/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invite');
    }
  };

  const handleCascadeDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await adminFetch(`/api/admin/users/${encodeURIComponent(deleteTarget.uuid)}`, {
        method: 'DELETE',
        body: JSON.stringify({ confirmUsername: confirmInput }),
      });
      setDeleteTarget(null);
      setConfirmInput('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {data && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Sovereign Users</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
              {data.summary.totalUsers}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Encrypted Assets</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
              {data.summary.totalAssets}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
            <div className="text-xs text-slate-500 dark:text-slate-400">Vault Space Allocated</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
              {formatBytes(data.summary.totalBytesUsed)}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
              <UserPlus className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
              Single-Use Onboarding Invites
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Invite links bypass closed registration once and burn atomically upon registration
            </p>
          </div>
        </div>

        <form onSubmit={handleMintInvite} className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[200px] flex-1">
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Recipient Note (optional)
            </label>
            <input
              type="text"
              value={inviteLabel}
              onChange={(e) => setInviteLabel(e.target.value)}
              placeholder="e.g. Mom's Phone or Studio Backup"
              maxLength={64}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Expires In
            </label>
            <select
              value={inviteHours}
              onChange={(e) => setInviteHours(Number(e.target.value))}
              className="mt-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value={24}>24 hours</option>
              <option value={72}>72 hours</option>
              <option value={168}>7 days</option>
              <option value={720}>30 days</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={minting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-cyan-700 disabled:opacity-50 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
          >
            <Link2 className="h-3.5 w-3.5" />
            {minting ? 'Minting…' : 'Mint Invite Link'}
          </button>
        </form>

        {mintedInviteUrl && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
            <code className="break-all font-mono text-xs text-emerald-800 dark:text-emerald-200">
              {mintedInviteUrl}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-400 dark:text-slate-950"
            >
              {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedUrl ? 'Copied' : 'Copy Link'}
            </button>
          </div>
        )}

        {invites.length > 0 && (
          <div className="mt-4 space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
              Active Pending Invites ({invites.length})
            </div>
            {invites.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex items-center gap-2.5">
                  <code className="font-mono text-[11px] text-cyan-700 dark:text-cyan-300">{inv.id}…</code>
                  {inv.label && <span className="font-medium text-slate-800 dark:text-slate-200">{inv.label}</span>}
                  <span className="text-slate-500">
                    expires {new Date(inv.expiresAt).toLocaleString()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevokeInvite(inv.id)}
                  className="text-xs font-medium text-rose-600 hover:text-rose-700 dark:text-rose-400"
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
            <Users className="h-4 w-4 text-amber-500 dark:text-amber-300" />
            Registered Sovereign Accounts
          </h3>
          <span className="font-mono text-[11px] text-slate-500">Strict non-PII projection</span>
        </div>

        {loading && !data ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading Lobster directory…</div>
        ) : !data || data.users.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No sovereign identities hatched yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Handle</th>
                  <th className="px-4 py-3">UUID</th>
                  <th className="px-4 py-3">Assets / Albums</th>
                  <th className="px-4 py-3">Storage / Quota</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Cascade Purge</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.users.map((user) => (
                  <tr key={user.uuid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      @{user.username}
                      {user.lobsterKeyCount > 0 && (
                        <span className="ml-2 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                          {user.lobsterKeyCount} lb-
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                      {user.uuid.slice(0, 8)}…
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {user.assetCount} photos · {user.albumCount} albums
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {formatBytes(user.bytesUsed)} / {formatBytes(user.quotaBytes)}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(user.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTarget(user);
                          setConfirmInput('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] font-medium text-rose-600 transition hover:bg-rose-500/10 dark:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                        Purge
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-white p-6 shadow-2xl dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <h4 className="font-display text-base font-bold text-rose-600 dark:text-rose-400">
                Cascade Purge @{deleteTarget.username}
              </h4>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              This permanently removes <strong>{deleteTarget.assetCount}</strong> encrypted assets,{' '}
              <strong>{deleteTarget.albumCount}</strong> albums, all share links, LobsterKeys, and unlinks{' '}
              <strong>{formatBytes(deleteTarget.bytesUsed)}</strong> of ciphertext blobs on disk. This cannot be undone.
            </p>
            <form onSubmit={handleCascadeDelete} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Type <code className="font-mono text-rose-600 dark:text-rose-300">{deleteTarget.username}</code> to confirm
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={confirmInput}
                  onChange={(e) => setConfirmInput(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleting || confirmInput !== deleteTarget.username}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-40"
                >
                  {deleting ? 'Purging…' : 'Permanently Purge Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
