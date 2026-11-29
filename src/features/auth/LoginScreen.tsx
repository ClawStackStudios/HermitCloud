/**
 * Two-Mode Zero-Knowledge Login Screen (`LoginScreen.tsx`)
 *
 * CaraBase parity:
 * - Mode 1: Drag & drop or select `hermitcloud_identity_<username>.json`
 * - Mode 2: Paste raw `hu-` ClawKey directly
 */

import { ArrowLeft, Eye, EyeOff, FileJson, KeyRound, Lock, UploadCloud } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.js';
import { ThemeToggle } from '../../context/ThemeContext.js';
import { CLAW_KEY_RE } from '../../lib/crypto/keyGen.js';
import { parseIdentityFileText } from '../../lib/identityFile.js';
import { type SignupStatusResponse, restApi } from '../../services/api/restAdapter.js';

export function LoginScreen() {
  const navigate = useNavigate();
  const { loginWithClawKey } = useAuth();

  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [pastedKey, setPastedKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<SignupStatusResponse | null>(null);

  useEffect(() => {
    restApi
      .getSignupStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  const canClawIn = status ? status.initialized : true;
  const signupsAllowed = status ? status.signupsAllowed : true;

  const handleIdentityFile = async (file: File) => {
    if (!canClawIn) return;
    setError(null);
    setBusy(true);
    try {
      const text = await file.text();
      const identity = parseIdentityFileText(text);
      await loginWithClawKey(identity.token);
      navigate('/photos', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not Claw In with identity file');
    } finally {
      setBusy(false);
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canClawIn) return;
    setError(null);
    const clean = pastedKey.trim();
    if (!CLAW_KEY_RE.test(clean)) {
      setError('Enter a valid 67-character hu- ClawKey (hu- followed by 64 letters/digits).');
      return;
    }
    setBusy(true);
    try {
      await loginWithClawKey(clean);
      navigate('/photos', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-slate-50 px-4 py-12 text-slate-900 transition-colors dark:bg-[#0f1419] dark:text-slate-100">
      <div className="mx-auto w-full max-w-md">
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
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Claw In</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Client-side HKDF key derivation · Zero server plaintext
              </p>
            </div>
          </div>

          {!canClawIn && (
            <div className="mt-5 rounded-2xl border border-amber-500/40 bg-amber-50 p-4 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <p className="font-semibold">No identities hatched on this server yet.</p>
              <p className="mt-1 text-amber-800 dark:text-amber-300/90">
                Hatch the first sovereign <code className="font-mono">hu-</code> identity before Clawing In.
              </p>
              <Link
                to="/setup"
                className="mt-3 inline-flex items-center rounded-xl bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
              >
                Hatch First Identity →
              </Link>
            </div>
          )}

          <div className="mt-6 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => {
                setMode('file');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'file'
                  ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-800 dark:text-cyan-300'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <FileJson className="h-3.5 w-3.5" />
              Identity File
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('paste');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'paste'
                  ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-800 dark:text-cyan-300'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Paste ClawKey
            </button>
          </div>

          {mode === 'file' ? (
            <div className="mt-6">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  if (canClawIn) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (!canClawIn) return;
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleIdentityFile(f);
                }}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
                  !canClawIn
                    ? 'cursor-not-allowed border-slate-200 bg-slate-100 opacity-50 dark:border-slate-800 dark:bg-slate-950/30'
                    : dragActive
                      ? 'cursor-pointer border-cyan-500 bg-cyan-50 dark:border-cyan-400 dark:bg-cyan-500/10'
                      : 'cursor-pointer border-slate-300 bg-slate-50 hover:border-cyan-500/60 dark:border-slate-700 dark:bg-slate-950/60 dark:hover:border-slate-500'
                }`}
              >
                <UploadCloud className="h-9 w-9 text-cyan-600 dark:text-cyan-400" />
                <span className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                  {busy ? 'Clawing In…' : 'Drop hermitcloud_identity.json here'}
                </span>
                <span className="mt-1 text-xs text-slate-500">or click to choose from your device</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={busy || !canClawIn}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleIdentityFile(f);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>
          ) : (
            <form onSubmit={handlePasteSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="hc-clawkey" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Human ClawKey (<code className="text-cyan-700 dark:text-cyan-300">hu-…</code>)
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="hc-clawkey"
                    type={showKey ? 'text' : 'password'}
                    autoFocus
                    required
                    disabled={!canClawIn}
                    value={pastedKey}
                    onChange={(e) => setPastedKey(e.target.value)}
                    placeholder="hu-..."
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pr-10 pl-3.5 font-mono text-xs text-cyan-800 placeholder-slate-400 focus:border-cyan-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-cyan-200 dark:placeholder-slate-600 dark:focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? 'Hide ClawKey' : 'Show ClawKey'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !canClawIn}
                title={!canClawIn ? 'Hatch the first identity before Clawing In' : undefined}
                className="w-full rounded-xl bg-cyan-600 py-3 text-sm font-semibold text-white transition hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
              >
                {busy ? 'Clawing In…' : 'Claw In →'}
              </button>
            </form>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="mt-6 border-t border-slate-200 pt-4 text-center text-xs text-slate-500 dark:border-slate-800/80">
            {signupsAllowed ? (
              <>
                Need a new sovereign identity?{' '}
                <Link to="/setup" className="font-medium text-cyan-700 hover:text-cyan-600 dark:text-cyan-400 dark:hover:text-cyan-300">
                  Hatch identity
                </Link>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-slate-400 dark:text-slate-500">
                <Lock className="h-3.5 w-3.5" />
                Public hatchbacks disabled (Invite Only)
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
