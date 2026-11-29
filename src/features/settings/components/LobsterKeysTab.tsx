/**
 * Scoped LobsterKeys Tab (`LobsterKeysTab.tsx`)
 *
 * Transposed from PinchPad `LobsterKeysTab.tsx`:
 * - Amber header + "Hatch New Key" button
 * - Dashed empty state confirming zero active agents when untouched
 * - LobsterKeyCard list with ConfirmDialog-gated Revoke & Delete
 * - SHA-256 pre-hashed agent handshake quickstart
 */

import { Key, Loader2, Plus, Terminal } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmDialog } from '../../../components/ui/ModalDialog.js';
import { type LobsterKeyRecord, restApi } from '../../../services/api/restAdapter.js';
import { LobsterKeyCard } from './LobsterKeyCard.js';
import { LobsterKeyWizard } from './LobsterKeyWizard.js';

export function LobsterKeysTab() {
  const [keys, setKeys] = useState<LobsterKeyRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<LobsterKeyRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LobsterKeyRecord | null>(null);

  const loadKeys = useCallback(async () => {
    try {
      setIsLoading(true);
      const list = await restApi.listAgentKeys();
      setKeys(list);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const executeRevoke = async () => {
    if (!revokeTarget) return;
    await restApi.revokeAgentKey(revokeTarget.id);
    setRevokeTarget(null);
    void loadKeys();
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    await restApi.deleteAgentKey(deleteTarget.id);
    setDeleteTarget(null);
    void loadKeys();
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-amber-600 dark:text-amber-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-amber-600 dark:text-amber-400">Lobster Keys©™</h2>
          <p className="mt-0.5 max-w-xl text-sm text-slate-600 dark:text-slate-300">
            Optional Layer-2 metadata credentials for autonomous agents — zero pixels, GPS, or FEKs ever exposed.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setWizardOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-bold text-white shadow-lg shadow-amber-500/20 transition-all hover:bg-amber-700"
        >
          <Plus className="h-4 w-4" />
          Hatch New Key
        </button>
      </div>

      {/* Key List or Empty State */}
      {keys.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-amber-500/30 bg-white/60 p-12 text-center dark:border-amber-500/25 dark:bg-slate-900/40">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-900/20">
            <Key className="h-7 w-7 text-amber-500" />
          </div>
          <h3 className="mb-2 text-base font-semibold text-slate-800 dark:text-slate-200">No Lobster Keys</h3>
          <p className="mb-5 max-w-sm text-sm text-slate-500 dark:text-slate-400">
            Your vault is currently strictly human-only. Hatch a scoped <code className="font-mono">lb-</code> key only
            if you want external agents to curate tags and albums.
          </p>
          <button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-500/50 px-4 py-2 text-sm font-medium text-amber-700 transition-colors hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-900/20"
          >
            <Plus className="h-4 w-4" />
            Create Your First Key
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {keys.map((k) => (
            <LobsterKeyCard
              key={k.id}
              lobster={k}
              onRequestRevoke={setRevokeTarget}
              onRequestDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      {/* Agent Handshake Quickstart */}
      <section className="rounded-xl border border-slate-200 bg-slate-900 p-4 font-mono text-[11px] leading-relaxed text-slate-300 shadow-sm dark:border-slate-800 dark:bg-slate-950">
        <div className="mb-2 flex items-center gap-2 text-slate-400">
          <Terminal className="h-3.5 w-3.5 text-amber-400" />
          <span>Agent Handshake Quickstart (SHA-256 Pre-Hashed)</span>
        </div>
        <pre className="overflow-x-auto text-cyan-200">{`KEY_HASH=$(printf "%s" "$LB_KEY" | sha256sum | cut -d' ' -f1)
TOKEN=$(curl -s -X POST ${window.location.origin}/api/auth/token \\
  -H "Content-Type: application/json" -d "{\\"keyHash\\":\\"$KEY_HASH\\"}" | jq -r .data.token)
curl -s -H "Authorization: Bearer $TOKEN" ${window.location.origin}/api/timeline/hierarchy`}</pre>
      </section>

      <LobsterKeyWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        onKeyHatched={(created) => setKeys((prev) => [created, ...prev])}
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={`Revoke "${revokeTarget?.name ?? ''}"?`}
        description="Revoking immediately invalidates all active bearer tokens issued to this LobsterKey. The key record remains visible in your audit history until deleted."
        confirmLabel="Revoke Key"
        destructive
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => void executeRevoke()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.name ?? ''}"?`}
        description="Permanently delete this LobsterKey? Any external agent using it will immediately lose access."
        confirmLabel="Delete Key"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void executeDelete()}
      />
    </div>
  );
}
