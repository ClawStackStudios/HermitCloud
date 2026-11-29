/**
 * 3-Step Download-Before-Register Setup Wizard (`SetupScreen.tsx`)
 *
 * Enforces two ClawStack invariants:
 * 1. Registration Gate: Genesis #1 always opens; subsequent signups follow `DISABLE_SIGNUPS`,
 *    SuperLobster runtime settings, or single-use `?invite=inv_...` links.
 * 2. Zero-Orphan Identity File: Generates `hu-` + UUIDv4 in browser memory and
 *    prompts JSON file download BEFORE transmitting `SHA-256(hu-)` to `/api/auth/register`.
 */

import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Lock, ShieldAlert } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SecretField } from '../../components/ui/SecretField.js';
import { useAuth } from '../../context/AuthContext.js';
import { ThemeToggle } from '../../context/ThemeContext.js';
import { generateClawKey, generateUuid } from '../../lib/crypto/keyGen.js';
import {
  type IdentityFile,
  buildIdentityFile,
  downloadIdentityFile,
  identityFileName,
} from '../../lib/identityFile.js';
import { captureInviteToken, clearPendingInviteToken } from '../../lib/inviteUrl.js';
import { type SignupStatusResponse, restApi } from '../../services/api/restAdapter.js';

export function SetupScreen() {
  const navigate = useNavigate();
  const { completeHatchedSession } = useAuth();

  const [gateChecking, setGateChecking] = useState(true);
  const [gateStatus, setGateStatus] = useState<SignupStatusResponse | null>(null);
  const [inviteToken, setInviteToken] = useState<string | null>(null);

  const [step, setStep] = useState<'username' | 'backup' | 'submitting'>('username');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [identity, setIdentity] = useState<IdentityFile | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [acknowledgedLossRisk, setAcknowledgedLossRisk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = captureInviteToken(window.location.search);
    setInviteToken(token);
    restApi
      .getSignupStatus(token ?? undefined)
      .then((s) => setGateStatus(s))
      .catch(() => setGateStatus(null))
      .finally(() => setGateChecking(false));
  }, []);

  const registrationOpen = gateStatus ? gateStatus.signupsAllowed : true;

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const clean = username.trim();
    if (!/^[a-zA-Z0-9_-]{2,48}$/.test(clean)) {
      setError('Username must be 2–48 characters (letters, numbers, underscores, or hyphens).');
      return;
    }
    const hatched = buildIdentityFile({
      username: clean,
      uuid: generateUuid(),
      token: generateClawKey(),
    });
    setIdentity(hatched);
    setDownloaded(false);
    setAcknowledgedLossRisk(false);
    setStep('backup');
  };

  const handleDownload = () => {
    if (!identity) return;
    downloadIdentityFile(identity);
    setDownloaded(true);
  };

  const handleFinalize = async () => {
    if (!identity) return;
    setError(null);
    setStep('submitting');
    try {
      await completeHatchedSession({
        uuid: identity.uuid,
        username: identity.username,
        huKey: identity.token,
        displayName: displayName.trim() || undefined,
        inviteToken: inviteToken ?? undefined,
      });
      clearPendingInviteToken();
      navigate('/photos', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
      setStep('backup');
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-slate-50 px-4 py-12 text-slate-900 transition-colors dark:bg-[#0f1419] dark:text-slate-100">
      <div className="mx-auto w-full max-w-lg">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm text-slate-500 transition hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Home
          </Link>
          <ThemeToggle />
        </div>

        <div className="mt-5 rounded-3xl border-2 border-cyan-500/30 bg-white p-7 shadow-xl dark:border-cyan-500/40 dark:bg-slate-900/90 dark:shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-100 text-xl dark:bg-cyan-500/15">
              🐚
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {gateStatus?.initialized ? 'Hatch Sovereign Identity' : 'Hatch First Identity'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Zero-knowledge ClawKey generation in browser memory
              </p>
            </div>
          </div>

          {gateStatus?.inviteValid && (
            <div className="mt-4 inline-flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Single-Use Invite Verified{gateStatus.inviteLabel ? ` · ${gateStatus.inviteLabel}` : ''}
            </div>
          )}

          {gateChecking ? (
            <div className="mt-8 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Checking vault registration gate…
            </div>
          ) : !registrationOpen ? (
            <div className="mt-6 space-y-4 rounded-2xl border border-amber-500/30 bg-amber-50 p-5 dark:bg-amber-500/10">
              <div className="flex items-center gap-2.5 text-amber-700 dark:text-amber-300">
                <Lock className="h-5 w-5 shrink-0" />
                <span className="font-semibold">Invite Only — Public Signups Closed</span>
              </div>
              <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {gateStatus?.disableSignupsEnforced
                  ? 'Public registration is locked by host policy (DISABLE_SIGNUPS=true). Ask your SuperLobster operator for a single-use invite link.'
                  : 'Public signups are currently closed on this HermitCloud instance. Request a single-use invite link or reopen signups in SuperLobster.'}
              </p>
              <Link
                to="/login"
                className="inline-block rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
              >
                Go to Claw In →
              </Link>
            </div>
          ) : step === 'username' ? (
            <form onSubmit={handleGenerate} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="hc-username"
                  className="flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400"
                >
                  Username <span className="text-xs text-cyan-600 dark:text-cyan-400">*</span>
                </label>
                <input
                  id="hc-username"
                  type="text"
                  autoFocus
                  required
                  maxLength={48}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. lucas"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 font-mono text-sm text-slate-900 placeholder-slate-400 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500 dark:focus:border-cyan-400"
                />
              </div>

              <div>
                <label
                  htmlFor="hc-display-name"
                  className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400"
                >
                  Display Name <span className="font-normal lowercase text-slate-400">(optional)</span>
                </label>
                <input
                  id="hc-display-name"
                  type="text"
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Lucas"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-900 placeholder-slate-400 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500 dark:focus:border-cyan-400"
                />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                className="w-full rounded-xl bg-cyan-600 py-3 text-sm font-semibold text-white transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
              >
                Hatch ClawKey in Browser →
              </button>
            </form>
          ) : (
            identity && (
              <div className="mt-6 space-y-5">
                <div className="rounded-2xl border border-amber-500/40 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                  <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    Save This Key Now — No Password Reset Exists
                  </div>
                  <p className="mt-1.5 text-amber-800/90 dark:text-amber-100/90">
                    Anyone holding <code className="font-mono">{identityFileName(identity.username)}</code> is you, and
                    losing it makes your encrypted photos permanently unrecoverable. HermitCloud stores only its SHA-256
                    hash.
                  </p>
                </div>

                <SecretField value={identity.token} label="Your Root Human ClawKey (hu-)" />

                <button
                  type="button"
                  onClick={handleDownload}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                    downloaded
                      ? 'border-emerald-500/50 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'border-cyan-600 bg-cyan-600 text-white hover:bg-cyan-700 dark:border-cyan-400 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300'
                  }`}
                >
                  {downloaded ? <CheckCircle2 className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                  {downloaded
                    ? `Downloaded ${identityFileName(identity.username)}`
                    : `1. Download ${identityFileName(identity.username)}`}
                </button>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={acknowledgedLossRisk}
                    onChange={(e) => setAcknowledgedLossRisk(e.target.checked)}
                    className="mt-0.5 rounded border-slate-400 accent-cyan-600 dark:border-slate-600 dark:accent-cyan-400"
                  />
                  <span>
                    I have saved my Identity JSON file in a safe place and understand the server never sees or stores my
                    plaintext <code className="text-cyan-700 dark:text-cyan-300">hu-</code> key.
                  </span>
                </label>

                {!downloaded && acknowledgedLossRisk && (
                  <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Strongly recommended: click Download above before registering.</span>
                  </div>
                )}

                {error && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
                    {error}
                  </div>
                )}

                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled={step === 'submitting'}
                    onClick={() => setStep('username')}
                    className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={!acknowledgedLossRisk || step === 'submitting'}
                    onClick={handleFinalize}
                    className="flex-1 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-emerald-400 dark:text-slate-950 dark:hover:bg-emerald-300"
                  >
                    {step === 'submitting' ? 'Sealing Owner Vault…' : '2. Confirm & Open Vault →'}
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
