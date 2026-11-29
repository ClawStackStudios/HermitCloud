/**
 * Stepped Lobster Key Hatching Wizard (`LobsterKeyWizard.tsx`)
 *
 * Transposed from PinchPad's multi-step Hatch Wizard, kept crisp (<240 lines):
 * Step 1: Agent Label & Layer-2 Permissions
 * Step 2: Rate Limit, Expiration & Review
 * Step 3: One-Time Plaintext Reveal (Eye-left-of-Copy) + JSON Download
 */

import { ArrowLeft, ArrowRight, CheckCircle2, Download, Loader2, Shield } from 'lucide-react';
import { useState } from 'react';
import { ModalDialog } from '../../../components/ui/ModalDialog.js';
import { SecretField } from '../../../components/ui/SecretField.js';
import { type LobsterKeyRecord, restApi } from '../../../services/api/restAdapter.js';

interface LobsterKeyWizardProps {
  open: boolean;
  onClose: () => void;
  onKeyHatched: (record: LobsterKeyRecord) => void;
}

type WizardStep = 'details' | 'limits' | 'revealed';

export function LobsterKeyWizard({ open, onClose, onKeyHatched }: LobsterKeyWizardProps) {
  const [step, setStep] = useState<WizardStep>('details');
  const [name, setName] = useState('');
  const [canRead, setCanRead] = useState(true);
  const [canWrite, setCanWrite] = useState(true);
  const [canEdit, setCanEdit] = useState(true);
  const [canDelete, setCanDelete] = useState(false);
  const [rateLimitPerMin, setRateLimitPerMin] = useState(120);
  const [expiresInDays, setExpiresInDays] = useState<string>('never');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hatched, setHatched] = useState<(LobsterKeyRecord & { plaintextKey: string }) | null>(null);

  const resetAndClose = () => {
    setStep('details');
    setName('');
    setCanRead(true);
    setCanWrite(true);
    setCanEdit(true);
    setCanDelete(false);
    setRateLimitPerMin(120);
    setExpiresInDays('never');
    setError(null);
    setHatched(null);
    setBusy(false);
    onClose();
  };

  const handleHatch = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await restApi.mintAgentKey({
        name: name.trim(),
        permissions: { canRead, canWrite, canEdit, canDelete },
        rateLimitPerMin,
        expiresInDays: expiresInDays === 'never' ? null : Number.parseInt(expiresInDays, 10),
      });
      setHatched(created);
      setStep('revealed');
      onKeyHatched(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to hatch LobsterKey');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadJson = () => {
    if (!hatched) return;
    const payload = {
      type: 'hermitcloud_lobster_key',
      id: hatched.id,
      name: hatched.name,
      key: hatched.plaintextKey,
      permissions: hatched.permissions,
      rateLimitPerMin: hatched.rateLimitPerMin,
      expiresAt: hatched.expiresAt,
      createdAt: hatched.createdAt,
      endpoint: window.location.origin,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lobster_key_${hatched.name.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const perms = [
    { id: 'read', label: 'Read', desc: 'Browse Year/Month/Day hierarchy, tags, cameras & albums', val: canRead, set: setCanRead },
    { id: 'write', label: 'Write', desc: 'Create new virtual Albums', val: canWrite, set: setCanWrite },
    { id: 'edit', label: 'Edit', desc: 'Tag photos, favorite/archive, and populate Albums', val: canEdit, set: setCanEdit },
    { id: 'delete', label: 'Delete', desc: 'Move items to soft Trash (never permanent purge)', val: canDelete, set: setCanDelete },
  ];

  const stepTitle =
    step === 'details'
      ? 'Hatch LobsterKey — 1. Details & Scopes'
      : step === 'limits'
        ? 'Hatch LobsterKey — 2. Limits & Review'
        : 'LobsterKey Hatched — Save Now';

  return (
    <ModalDialog open={open} onClose={resetAndClose} title={stepTitle} maxWidthClass="max-w-lg">
      {step === 'details' && (
        <div className="space-y-5 text-sm">
          <div>
            <label htmlFor="wizard-key-name" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Agent Label
            </label>
            <input
              id="wizard-key-name"
              type="text"
              autoFocus
              maxLength={64}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. AlbumCuratorBot"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              <Shield className="h-3.5 w-3.5" />
              Layer-2 Metadata Permissions
            </div>
            {perms.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-start gap-2.5 rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-900">
                <input
                  type="checkbox"
                  checked={p.val}
                  onChange={(e) => p.set(e.target.checked)}
                  className="mt-0.5 accent-amber-500"
                />
                <span className="text-xs leading-snug text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white">{p.label}</strong> — {p.desc}
                </span>
              </label>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!name.trim()}
              onClick={() => setStep('limits')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next: Limits
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {step === 'limits' && (
        <div className="space-y-5 text-sm">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="wizard-rate" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Rate Limit
              </label>
              <select
                id="wizard-rate"
                value={String(rateLimitPerMin)}
                onChange={(e) => setRateLimitPerMin(Number.parseInt(e.target.value, 10))}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="60">60 req/min</option>
                <option value="120">120 req/min (Default)</option>
                <option value="300">300 req/min</option>
                <option value="600">600 req/min</option>
              </select>
            </div>

            <div>
              <label htmlFor="wizard-expiry" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Expiration
              </label>
              <select
                id="wizard-expiry"
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="never">Never Expires</option>
                <option value="30">30 Days</option>
                <option value="90">90 Days</option>
                <option value="365">1 Year</option>
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/30 bg-amber-50 p-4 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="font-bold">Zero-Knowledge Boundary Summary</div>
            <p className="mt-1 leading-relaxed">
              <strong>{name.trim()}</strong> will receive scoped access to Layer-2 metadata only (never pixels,
              thumbnails, GPS coordinates, FEKs, or permanent Trash purge).
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep('details')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleHatch()}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2 text-sm font-bold text-white shadow-md shadow-amber-500/20 transition hover:bg-amber-700 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {busy ? 'Hatching…' : 'Hatch LobsterKey'}
            </button>
          </div>
        </div>
      )}

      {step === 'revealed' && hatched && (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-50 p-3.5 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              <strong>{hatched.name}</strong> is active! Copy or download this <code className="font-mono">lb-</code>{' '}
              key now — HermitCloud stores only its SHA-256 hash and will never display it again.
            </span>
          </div>

          <SecretField value={hatched.plaintextKey} label="Plaintext LobsterKey (Shown Once)" />

          <div className="flex flex-wrap justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-2 rounded-xl border-2 border-amber-500/50 px-4 py-2 text-xs font-bold text-amber-700 transition hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-900/20"
            >
              <Download className="h-4 w-4" />
              Download Key JSON
            </button>
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-xl bg-cyan-700 px-5 py-2 text-sm font-bold text-white hover:bg-cyan-800"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
