/**
 * Lobster Key Card (`LobsterKeyCard.tsx`)
 *
 * Transposed from PinchPad `LobsterKeyCard.tsx` while preserving HermitCloud's
 * Hash-Only Key Ledger invariant:
 * - Displays active/revoked status badge, color-coded Layer-2 permission pills,
 *   creation/expiry dates, rate limit, and safe fingerprint (`lb-xxxxxxxx…`)
 * - Never exposes or stores plaintext `lb-` keys after minting
 */

import { AlertTriangle, Clock, Gauge, Key, Shield, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import type { LobsterKeyRecord } from '../../../services/api/restAdapter.js';

interface LobsterKeyCardProps {
  lobster: LobsterKeyRecord;
  onRequestRevoke: (key: LobsterKeyRecord) => void;
  onRequestDelete: (key: LobsterKeyRecord) => void;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const PERM_STYLES: Record<string, { label: string; className: string }> = {
  canRead: {
    label: 'Read',
    className: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  },
  canWrite: {
    label: 'Write',
    className: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  },
  canEdit: {
    label: 'Edit',
    className: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  },
  canDelete: {
    label: 'Delete',
    className: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  },
};

export function LobsterKeyCard({ lobster, onRequestRevoke, onRequestDelete }: LobsterKeyCardProps) {
  const isRevoked = Boolean(lobster.revokedAt);
  const isExpired = Boolean(lobster.expiresAt && lobster.expiresAt <= new Date().toISOString());
  const isActive = !isRevoked && !isExpired;

  const activePerms = (Object.keys(PERM_STYLES) as Array<keyof LobsterKeyRecord['permissions']>).filter(
    (k) => lobster.permissions[k],
  );

  return (
    <article
      className={`rounded-xl border-2 bg-white p-5 transition-all dark:bg-slate-900 ${
        isActive
          ? 'border-amber-500/30 hover:shadow-md hover:shadow-amber-500/10 dark:border-amber-500/40'
          : 'border-slate-200 opacity-65 dark:border-slate-800'
      }`}
    >
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={`rounded-lg p-2 ${
              isActive ? 'bg-amber-100 dark:bg-amber-900/30' : 'bg-slate-100 dark:bg-slate-800'
            }`}
          >
            <Shield
              className={`h-5 w-5 ${isActive ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`}
            />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-slate-900 dark:text-slate-50">{lobster.name}</h3>
              {isActive ? (
                <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700 dark:bg-green-900/30 dark:text-green-400">
                  Active
                </span>
              ) : isRevoked ? (
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-400">
                  Revoked
                </span>
              ) : (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                  Expired
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          {isActive && (
            <button
              type="button"
              onClick={() => onRequestRevoke(lobster)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <XCircle className="h-3.5 w-3.5" />
              Revoke
            </button>
          )}
          <button
            type="button"
            onClick={() => onRequestDelete(lobster)}
            aria-label={`Delete key ${lobster.name}`}
            title="Delete key"
            className="rounded-lg border border-red-200 p-1.5 text-red-500 transition-colors hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-900/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Metadata Grid */}
      <div className="mb-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div className="flex items-start gap-2 text-slate-600 sm:col-span-2 dark:text-slate-300">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <span className="mt-0.5">Layer-2 Scopes:</span>
          <div className="ml-1 flex flex-wrap gap-1.5">
            {activePerms.length > 0 ? (
              activePerms.map((key) => {
                const badge = PERM_STYLES[key];
                return (
                  <span key={key} className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}>
                    {badge.label}
                  </span>
                );
              })
            ) : (
              <span className="mt-0.5 font-medium text-slate-900 dark:text-slate-50">None</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          <Clock className="h-4 w-4 text-slate-400" />
          <span>Created:</span>
          <span className="font-medium text-slate-900 dark:text-slate-50">{formatDate(lobster.createdAt)}</span>
        </div>

        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          <Gauge className="h-4 w-4 text-slate-400" />
          <span>Rate limit:</span>
          <span className="font-medium text-slate-900 dark:text-slate-50">{lobster.rateLimitPerMin} req/min</span>
        </div>

        {lobster.expiresAt && (
          <div className="flex items-center gap-2 text-slate-600 sm:col-span-2 dark:text-slate-300">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            <span>Expires:</span>
            <span className="font-medium text-amber-600 dark:text-amber-400">{formatDate(lobster.expiresAt)}</span>
          </div>
        )}
      </div>

      {/* Hash-Only Fingerprint Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3.5 dark:border-slate-800">
        <div className="flex items-center gap-2 overflow-hidden">
          <Key className="h-4 w-4 shrink-0 text-slate-400" />
          <code className="truncate font-mono text-xs text-slate-600 dark:text-slate-300">
            {lobster.keyFingerprint}
          </code>
        </div>
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          <ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
          SHA-256 Hash-Only
        </span>
      </div>
    </article>
  );
}
