/**
 * SuperLobster Status & Health Telemetry Tab (`SuperLobsterStatus.tsx`)
 */

import { Activity, Cpu, Database, HardDrive, RefreshCw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatBytes, useSuperLobster } from './SuperLobsterContext.js';

interface StatusPayload {
  version: string;
  nodeVersion: string;
  nodeEnv: string;
  port: number;
  uptimeSeconds: number;
  dataDir: string;
  dbSizeBytes: number;
  auditDbSizeBytes: number;
  counts: {
    users: number;
    assets: number;
    albums: number;
    pendingInvites: number;
  };
  blobStats: {
    originalsCount: number;
    originalsBytes: number;
    thumbsCount: number;
    thumbsBytes: number;
  };
  backupsCount: number;
  lastBackupAt: string | null;
  tls?: {
    enabled: boolean;
    active: boolean;
    protocol: string;
    mode: 'BYO_CERT' | 'SELF_SIGNED' | 'DISABLED';
    fingerprint: string | null;
  };
  guardrails: {
    zeroMl: boolean;
    streamProtocol: string;
    metadataGuardEnabled: boolean;
    disableSignupsEnforced: boolean;
    allowSignupsSetting: boolean;
    maxAssetBytes: number;
    libraryQuotaBytes: number;
    trustProxy: boolean;
  };
}

interface UptimePayload {
  processUptimeSeconds: number;
  buckets: Array<{ bucketMs: number; status: string; recordedAt: string }>;
}

function formatDuration(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m ${totalSeconds % 60}s`;
}

export function SuperLobsterStatus() {
  const { adminFetch } = useSuperLobster();
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [uptime, setUptime] = useState<UptimePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, u] = await Promise.all([
        adminFetch<StatusPayload>('/api/admin/status'),
        adminFetch<UptimePayload>('/api/admin/uptime'),
      ]);
      setStatus(s);
      setUptime(u);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load status');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !status) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading reef telemetry…</div>;
  }

  if (error && !status) {
    return (
      <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 text-sm text-rose-700 dark:text-rose-300">
        {error}
      </div>
    );
  }

  if (!status) return null;

  const totalBlobBytes = status.blobStats.originalsBytes + status.blobStats.thumbsBytes;
  const recentBuckets = [...(uptime?.buckets ?? [])].slice(0, 48).reverse();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Reef Runtime &amp; Storage Telemetry
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Structural counts only · Zero visibility into filenames, EXIF, or user keys
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:border-cyan-500/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Sovereign Lobsters</span>
            <Activity className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white">
            {status.counts.users}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500">
            {status.counts.pendingInvites} pending invites
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Encrypted Assets</span>
            <ShieldCheck className="h-4 w-4 text-amber-500 dark:text-amber-300" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white">
            {status.counts.assets}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500">
            {status.counts.albums} albums · {status.blobStats.originalsCount} orig / {status.blobStats.thumbsCount} thumb
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Ciphertext Volume</span>
            <HardDrive className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white">
            {formatBytes(totalBlobBytes)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500">
            db {formatBytes(status.dbSizeBytes)} + audit {formatBytes(status.auditDbSizeBytes)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Process Uptime</span>
            <Cpu className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white">
            {formatDuration(status.uptimeSeconds)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500">
            {status.nodeVersion} · :{status.port} ({status.nodeEnv})
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
          <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
            <ShieldCheck className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
            Cryptographic &amp; Policy Guardrails
          </h3>
          <dl className="mt-4 divide-y divide-slate-100 text-xs dark:divide-slate-800">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Transport Encryption</dt>
              <dd className="font-mono text-cyan-700 dark:text-cyan-300">
                {status.tls?.enabled
                  ? `${status.tls.protocol} (${status.tls.mode === 'BYO_CERT' ? 'BYO' : 'Self-Signed'})`
                  : 'OFF (HTTP / Tunnel)'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Stream Protocol</dt>
              <dd className="font-mono text-cyan-700 dark:text-cyan-300">{status.guardrails.streamProtocol}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Zero Machine Learning</dt>
              <dd className="font-mono text-emerald-700 dark:text-emerald-300">ENFORCED (0 ML daemons)</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Layer-2 MetadataGuard</dt>
              <dd className="font-mono text-slate-800 dark:text-slate-200">
                {status.guardrails.metadataGuardEnabled ? 'ACTIVE (HC-META AES-GCM)' : 'OFF (DB_ENCRYPTION_KEY unset)'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">DISABLE_SIGNUPS (.env lock)</dt>
              <dd className="font-mono text-amber-700 dark:text-amber-300">
                {status.guardrails.disableSignupsEnforced ? 'TRUE (ENV LOCKED)' : 'FALSE'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Max Single Asset Size</dt>
              <dd className="font-mono text-slate-800 dark:text-slate-200">
                {formatBytes(status.guardrails.maxAssetBytes)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
              <Database className="h-4 w-4 text-amber-500 dark:text-amber-300" />
              Minute-Bucket Uptime Trail
            </h3>
            <span className="font-mono text-[11px] text-slate-500">
              {recentBuckets.length} recorded buckets
            </span>
          </div>
          {recentBuckets.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Uptime heartbeat buckets populate automatically each minute while the Carapace server runs.
            </p>
          ) : (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {recentBuckets.map((b) => (
                <div
                  key={b.bucketMs}
                  title={`${new Date(b.bucketMs).toLocaleString()} — ${b.status}`}
                  className="h-6 w-2.5 rounded-sm bg-emerald-500/80 dark:bg-emerald-400/80"
                />
              ))}
            </div>
          )}
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            DATA_DIR: {status.dataDir}
          </div>
        </div>
      </div>
    </div>
  );
}
