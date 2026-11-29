/**
 * ShellGuard-Aligned Two-Mode Zero-Knowledge Login Screen (`LoginScreen.tsx`)
 *
 * - Mode 1 (`upload`): Select or drop `hermitcloud_identity_<username>.json`, preview filename, click Claw In
 * - Mode 2 (`paste`): Paste raw `hu-` ClawKey (or full JSON) with live 67-char validation
 */

import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  Upload,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.js';
import { ThemeToggle } from '../../context/ThemeContext.js';
import { CLAW_KEY_RE } from '../../lib/crypto/keyGen.js';
import { parseIdentityFileText } from '../../lib/identityFile.js';
import { type SignupStatusResponse, restApi } from '../../services/api/restAdapter.js';

function cleanKeyString(raw: string): string {
  let cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function extractClawKeyFromText(rawText: string): string {
  const clean = cleanKeyString(rawText);
  if (CLAW_KEY_RE.test(clean)) return clean;

  try {
    const parsed = parseIdentityFileText(clean);
    return cleanKeyString(parsed.token);
  } catch {
    // Fallback for ShellGuard-style key aliases (`key` / `secret` / `identityKey`)
    try {
      const obj = JSON.parse(clean) as Record<string, unknown>;
      const candidate = obj.token ?? obj.key ?? obj.secret ?? obj.identityKey;
      if (typeof candidate === 'string') {
        const trimmed = cleanKeyString(candidate);
        if (CLAW_KEY_RE.test(trimmed)) return trimmed;
      }
    } catch {
      // Not valid JSON
    }
  }
  throw new Error(
    'Could not extract a valid 67-character hu- ClawKey from this file or input.',
  );
}

export function LoginScreen() {
  const navigate = useNavigate();
  const { loginWithClawKey } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<'upload' | 'paste'>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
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
  const isPastedKeyValid = CLAW_KEY_RE.test(cleanKeyString(pastedKey));

  const acceptIdentityFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) {
      setError('Please select a .json identity file.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    setError(null);
  };

  const handleClawIn = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canClawIn || busy) return;
    setError(null);

    if (mode === 'upload' && !selectedFile) {
      setError('Please select or drop your Identity File (.json).');
      return;
    }
    if (mode === 'paste' && !pastedKey.trim()) {
      setError('Enter or paste your 67-character hu- ClawKey.');
      return;
    }

    setBusy(true);
    try {
      const huKey =
        mode === 'upload'
          ? extractClawKeyFromText(await selectedFile!.text())
          : extractClawKeyFromText(pastedKey);
      await loginWithClawKey(huKey);
      navigate('/photos', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Identity verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-slate-50 px-4 py-12 text-slate-900 transition-colors dark:bg-[#0f1419] dark:text-slate-100">
      <div className="relative mx-auto w-full max-w-sm rounded-2xl border border-slate-200 border-t-2 border-t-cyan-500 bg-white p-6 shadow-2xl transition-colors dark:border-slate-800 dark:border-t-cyan-400 dark:bg-slate-900">
        {/* Top Row: Back to Home + ThemeToggle */}
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Home
          </Link>
          <ThemeToggle />
        </div>

        {/* Centered Brand Header */}
        <div className="mt-5 mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-cyan-500/40 bg-gradient-to-br from-cyan-500 to-amber-500 p-1 shadow-lg shadow-cyan-500/20">
            <img
              src="/assets/hermitcloud-icon.jpg"
              alt="HermitCloud"
              className="h-full w-full rounded-xl object-cover"
            />
          </div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Claw In
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Claw In with your HermitCloud©™ identity
          </p>
        </div>

        {!canClawIn && (
          <div className="mb-5 rounded-xl border border-amber-500/40 bg-amber-50 p-3.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <p className="font-semibold">No identities hatched on this server yet.</p>
            <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300/90">
              Hatch the first sovereign <code className="font-mono">hu-</code> identity before Clawing In.
            </p>
            <Link
              to="/setup"
              className="mt-2.5 inline-flex items-center rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950"
            >
              Hatch First Identity →
            </Link>
          </div>
        )}

        {/* Solid Mode Toggle Tabs */}
        <div className="mb-5 flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('upload');
              setError(null);
            }}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-all ${
              mode === 'upload'
                ? 'bg-cyan-600 text-white shadow-sm dark:bg-cyan-400 dark:text-slate-950'
                : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700/50 dark:hover:text-slate-200'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            Upload File
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('paste');
              setError(null);
            }}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-all ${
              mode === 'paste'
                ? 'bg-cyan-600 text-white shadow-sm dark:bg-cyan-400 dark:text-slate-950'
                : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700/50 dark:hover:text-slate-200'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Paste ClawKey©™
          </button>
        </div>

        <form onSubmit={(e) => void handleClawIn(e)}>
          {mode === 'upload' ? (
            <div className="mb-5 space-y-4">
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-slate-200">
                  Your Identity File
                </div>
                <div
                  role="button"
                  tabIndex={canClawIn ? 0 : -1}
                  onClick={() => canClawIn && fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (canClawIn && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (canClawIn) setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    if (!canClawIn) return;
                    acceptIdentityFile(e.dataTransfer.files?.[0]);
                  }}
                  className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                    !canClawIn
                      ? 'cursor-not-allowed border-slate-200 bg-slate-100 opacity-50 dark:border-slate-800 dark:bg-slate-950/40'
                      : selectedFile
                        ? 'cursor-pointer border-cyan-500 bg-cyan-500/5 dark:bg-cyan-500/10'
                        : dragActive
                          ? 'cursor-pointer border-cyan-500 bg-cyan-50 dark:bg-cyan-500/10'
                          : 'cursor-pointer border-slate-300 hover:border-cyan-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:border-cyan-400 dark:hover:bg-slate-800/45'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    disabled={busy || !canClawIn}
                    className="hidden"
                    onChange={(e) => {
                      acceptIdentityFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  {selectedFile ? (
                    <div className="flex items-center justify-center gap-2 text-sm font-medium text-cyan-700 dark:text-cyan-300">
                      <FileText className="h-5 w-5 shrink-0" />
                      <span className="truncate">{selectedFile.name}</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center">
                      <Upload className="mb-2 h-6 w-6 text-slate-400" />
                      <p className="mb-1 text-sm font-medium text-slate-900 dark:text-slate-200">
                        Click or drop your identity file
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">.json files only</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Amber Warning Box (ShellGuard parity) */}
              <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 dark:border-amber-900/40 dark:bg-amber-950/20">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
                <div>
                  <h3 className="mb-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    Can&apos;t find your identity file?
                  </h3>
                  <p className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-400/90">
                    Your identity file is the only way to access your photo vault. Without it, ciphertext cannot be unwrapped.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="mb-5 space-y-4">
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-slate-200">
                  ClawKey©™
                </div>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    autoFocus
                    disabled={!canClawIn}
                    placeholder="hu-..."
                    value={pastedKey}
                    onChange={(e) => {
                      setPastedKey(e.target.value);
                      if (error) setError(null);
                    }}
                    spellCheck={false}
                    className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-10 pl-3.5 font-mono text-xs text-slate-900 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? 'Hide ClawKey' : 'Show ClawKey'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {isPastedKeyValid && (
                  <p className="mt-1.5 flex items-center gap-1 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Valid 67-char ClawKey©™ format
                  </p>
                )}
              </div>

              <div className="flex gap-3 rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3.5 dark:border-cyan-500/30 dark:bg-cyan-500/10">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
                <div>
                  <h3 className="mb-0.5 text-xs font-semibold text-slate-900 dark:text-slate-200">
                    One-Field Login
                  </h3>
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    Your <code className="font-mono">hu-</code> ClawKey (or full identity JSON) is all you need to Claw In.
                  </p>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-center text-xs font-medium text-rose-600 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-400">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={
              busy ||
              !canClawIn ||
              (mode === 'upload' && !selectedFile) ||
              (mode === 'paste' && !pastedKey.trim())
            }
            title={!canClawIn ? 'Hatch the first identity before Clawing In' : undefined}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 to-sky-600 py-3 text-sm font-semibold text-white shadow-md shadow-cyan-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 dark:from-cyan-400 dark:to-sky-400 dark:text-slate-950"
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Clawing In…
              </>
            ) : (
              <>
                <KeyRound className="h-4 w-4" />
                {mode === 'upload' ? 'Claw In with Identity File' : 'Claw In with ClawKey©™'}
              </>
            )}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-200 pt-5 text-center text-xs text-slate-500 dark:border-slate-800">
          {signupsAllowed ? (
            <>
              New to the reef?{' '}
              <Link
                to="/setup"
                className="ml-1 font-bold text-cyan-600 hover:underline dark:text-cyan-400"
              >
                Hatch a New Identity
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
  );
}
