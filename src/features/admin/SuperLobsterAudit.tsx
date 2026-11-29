/**
 * SuperLobster Segregated Audit Log Tab (`SuperLobsterAudit.tsx`)
 */

import { RefreshCw, ScrollText } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSuperLobster } from './SuperLobsterContext.js';

interface AuditRow {
  id: string;
  timestamp: string;
  ownerUuid: string | null;
  actorType: string;
  actorLabel: string;
  action: string;
  targetId: string | null;
  ipAddress: string;
  detail: string;
}

interface AuditResponse {
  total: number;
  events: AuditRow[];
}

function actorBadgeClass(actorType: string, actorLabel: string): string {
  if (actorLabel === 'superlobster') {
    return 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300';
  }
  if (actorType === 'human') {
    return 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300';
  }
  if (actorType === 'agent') {
    return 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300';
  }
  return 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';
}

export function SuperLobsterAudit() {
  const { adminFetch } = useSuperLobster();
  const [data, setData] = useState<AuditResponse | null>(null);
  const [actorType, setActorType] = useState('');
  const [actionSearch, setActionSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: '75' });
      if (actorType) qs.set('actorType', actorType);
      if (actionSearch.trim()) qs.set('action', actionSearch.trim());
      const res = await adminFetch<AuditResponse>(`/api/admin/audit?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit log');
    } finally {
      setLoading(false);
    }
  }, [adminFetch, actorType, actionSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Segregated Audit Trail (<code className="font-mono text-sm">audit.sqlite</code>)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Sensitive keys, tokens, and filenames are automatically scrubbed to <code className="font-mono">[REDACTED]</code>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={actorType}
            onChange={(e) => setActorType(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="">All Actors</option>
            <option value="system">System / SuperLobster</option>
            <option value="human">hu- Humans</option>
            <option value="agent">lb- Agents</option>
            <option value="public">Public</option>
          </select>

          <input
            type="text"
            value={actionSearch}
            onChange={(e) => setActionSearch(e.target.value)}
            placeholder="Filter action…"
            className="w-44 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          />

          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <span className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
            <ScrollText className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
            Events
          </span>
          <span className="font-mono text-[11px] text-slate-500">{data?.total ?? 0} total matching</span>
        </div>

        {loading && !data ? (
          <div className="p-8 text-center text-xs text-slate-500">Reading audit stream…</div>
        ) : !data || data.events.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No audit events match your filter.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.events.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${actorBadgeClass(ev.actorType, ev.actorLabel)}`}
                  >
                    {ev.actorLabel}
                  </span>
                  <code className="font-mono font-semibold text-slate-900 dark:text-white">{ev.action}</code>
                  {ev.detail !== '{}' && (
                    <code className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{ev.detail}</code>
                  )}
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  {new Date(ev.timestamp).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
