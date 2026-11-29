/**
 * SuperLobster Database Backups Tab (`SuperLobsterBackups.tsx`)
 */

import { ArchiveRestore, HardDrive, Play } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatBytes, useSuperLobster } from './SuperLobsterContext.js';

interface BackupEntry {
  timestamp: string;
  stamp: string;
  dbFile: string;
  dbBytes: number;
  dbSha256: string;
  auditFile: string;
  auditBytes: number;
  auditSha256: string;
  manifestFile: string;
  blobInventory: {
    originalsCount: number;
    originalsBytes: number;
    thumbsCount: number;
    thumbsBytes: number;
  };
}

interface BackupsResponse {
  backupDir: string;
  backups: BackupEntry[];
}

export function SuperLobsterBackups() {
  const { adminFetch } = useSuperLobster();
  const [data, setData] = useState<BackupsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<BackupsResponse>('/api/admin/backups');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to list backups');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRunBackup = async () => {
    setRunning(true);
    setError(null);
    try {
      await adminFetch<BackupEntry>('/api/admin/backup', { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Online SQLite Snapshots &amp; Recovery
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Zero HTTP downloads: snapshots are written with <code className="font-mono">0600</code> permissions on the host volume
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleRunBackup()}
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-cyan-700 disabled:opacity-50 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
        >
          <Play className="h-3.5 w-3.5" />
          {running ? 'Snapshotting…' : 'Back Up Now'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="rounded-2xl border border-amber-500/35 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950 dark:bg-amber-500/10 dark:text-amber-200">
        <div className="flex items-center gap-2 font-semibold">
          <HardDrive className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
          Important: Snapshot Pairing with Sharded Photo Blobs
        </div>
        <p className="mt-1.5">
          SQLite snapshots capture <code className="font-mono">db.sqlite</code> and{' '}
          <code className="font-mono">audit.sqlite</code> under{' '}
          <code className="font-mono">{data?.backupDir ?? 'data/backups'}</code>. Encrypted media streams live under{' '}
          <code className="font-mono">data/blobs/</code> — always back up your entire bind-mounted{' '}
          <code className="font-mono">data/</code> directory for full disaster recovery.
        </p>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
            <ArchiveRestore className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
            Snapshot Ledger ({data?.backups.length ?? 0})
          </h3>
        </div>

        {loading && !data ? (
          <div className="p-8 text-center text-xs text-slate-500">Scanning snapshot directory…</div>
        ) : !data || data.backups.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No snapshots created yet. Click &ldquo;Back Up Now&rdquo; to create an online checkpoint.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">DB + Audit Size</th>
                  <th className="px-4 py-3">Blob Inventory</th>
                  <th className="px-4 py-3">DB SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.backups.map((b) => (
                  <tr key={b.stamp}>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                      {new Date(b.timestamp).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {formatBytes(b.dbBytes)} / {formatBytes(b.auditBytes)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {b.blobInventory.originalsCount} orig ({formatBytes(b.blobInventory.originalsBytes)})
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-cyan-700 dark:text-cyan-300">
                      {b.dbSha256.slice(0, 16)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
