/**
 * Active Share Links Manager (`SharesManagePage.tsx`)
 */

import { Eye, Share2, ShieldOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { type ShareRecord, restApi } from '../../services/api/restAdapter.js';

export function SharesManagePage() {
  const [shares, setShares] = useState<ShareRecord[]>([]);

  const load = useCallback(async () => {
    const res = await restApi.listShares();
    setShares(res.shares);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="px-4 py-6 sm:px-7">
      <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Zero-Knowledge Share Links</h1>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Manage public links. Because the <code className="text-cyan-700 dark:text-cyan-300">#ShareSecret</code> never
        touches the server, links cannot be reconstructed once closed — only revoked.
      </p>

      {shares.length === 0 ? (
        <div className="mt-16 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-slate-300 bg-white/70 px-6 py-20 text-center dark:border-slate-800 dark:bg-slate-900/30">
          <Share2 className="h-10 w-10 text-cyan-600 dark:text-cyan-400" />
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-white">
            No Share Links Minted
          </h2>
          <p className="mt-1.5 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Click the Share icon on any photo in the Lightbox or inside any Album to mint an end-to-end encrypted link.
          </p>
        </div>
      ) : (
        <div className="mt-7 space-y-3">
          {shares.map((s) => {
            const isRevoked = Boolean(s.revokedAt);
            const isExpired = s.expiresAt ? s.expiresAt <= new Date().toISOString() : false;
            return (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/60"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{s.titlePublic}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {s.kind} · {s.itemCount}
                    </span>
                    {isRevoked ? (
                      <span className="rounded bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] text-rose-700 dark:text-rose-300">
                        Revoked
                      </span>
                    ) : isExpired ? (
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                        Expired
                      </span>
                    ) : (
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                        Active
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 font-mono text-xs text-slate-500">
                    <span>Token: {s.token.slice(0, 14)}…</span>
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3.5 w-3.5" /> {s.viewCount} views
                    </span>
                    <span>EXIF: {s.includeExif ? 'Included' : 'Stripped'}</span>
                  </div>
                </div>

                {!isRevoked && !isExpired && (
                  <button
                    type="button"
                    onClick={async () => {
                      await restApi.revokeShare(s.id);
                      void load();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                  >
                    <ShieldOff className="h-3.5 w-3.5" />
                    Revoke Link
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
