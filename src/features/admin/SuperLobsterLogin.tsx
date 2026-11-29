/**
 * SuperLobster Gateway & Sealed Setup Card (`SuperLobsterLogin.tsx`)
 *
 * Tuned to HermitCloud Ocean Cyan + Warm Amber Reef Modernist tokens.
 */

import { Check, Copy, Eye, EyeOff, KeyRound, ShieldAlert, Terminal } from 'lucide-react';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ThemeToggle } from '../../context/ThemeContext.js';
import { useSuperLobster } from './SuperLobsterContext.js';

const ENV_SNIPPET = `# Generate a strong 48-char hex SuperLobster token:
openssl rand -hex 24

# Paste into .env and restart HermitCloud:
ADMIN_TOKEN=<paste-generated-hex-here>
DISABLE_SIGNUPS=false`;

export function SuperLobsterLogin() {
  const { disabled, login } = useSuperLobster();
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = token.trim();
    if (!trimmed) {
      setError('Enter the ADMIN_TOKEN configured in your server .env.');
      return;
    }
    setBusy(true);
    try {
      await login(trimmed);
      setToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication rejected');
    } finally {
      setBusy(false);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(ENV_SNIPPET);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-slate-50 px-4 py-12 text-slate-900 transition-colors dark:bg-[#0f1419] dark:text-[#faf8f6]">
      <div className="mx-auto w-full max-w-lg">
        <div className="mb-5 flex items-center justify-between">
          <Link
            to="/"
            className="text-xs font-medium text-slate-500 transition hover:text-cyan-600 dark:text-slate-400 dark:hover:text-cyan-300"
          >
            ← Back to HermitCloud
          </Link>
          <ThemeToggle />
        </div>

        <div className="rounded-3xl border-2 border-cyan-500/35 bg-white p-7 shadow-xl dark:border-cyan-500/35 dark:bg-slate-900/90 dark:shadow-2xl">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500 to-amber-500 text-2xl shadow-md shadow-cyan-500/20">
              🦞
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  SuperLobster
                </h1>
                <span className="rounded-md border border-amber-500/40 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                  Control Plane
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Zero-knowledge instance operations · Isolated cookie session
              </p>
            </div>
          </div>

          {disabled ? (
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl border border-amber-500/40 bg-amber-50 p-4 dark:bg-amber-500/10">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-200">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  Control Plane Sealed (HTTP 503)
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-amber-900/90 dark:text-amber-200/80">
                  No strong <code className="font-mono font-semibold">ADMIN_TOKEN</code> (&ge; 16
                  chars, non-placeholder) is configured in <code className="font-mono">.env</code>.
                  Following ClawStack&apos;s Vaultwarden fail-closed guardrail, all{' '}
                  <code className="font-mono">/api/admin/*</code> endpoints remain sealed until enabled
                  on the host.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-900 p-4 text-xs text-slate-200 dark:border-slate-800 dark:bg-slate-950">
                <div className="mb-2 flex items-center justify-between text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                    <Terminal className="h-3.5 w-3.5 text-cyan-400" />
                    Host Setup (.env)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySnippet()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 transition hover:border-cyan-500 hover:text-cyan-300"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="overflow-x-auto font-mono leading-relaxed text-cyan-200">{ENV_SNIPPET}</pre>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="hc-admin-token"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Instance <code className="font-mono text-cyan-700 dark:text-cyan-300">ADMIN_TOKEN</code>
                </label>
                <div className="relative mt-1.5">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cyan-600 dark:text-cyan-400" />
                  <input
                    id="hc-admin-token"
                    type={showToken ? 'text' : 'password'}
                    autoFocus
                    required
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Enter server .env ADMIN_TOKEN…"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pr-10 pl-10 font-mono text-xs text-slate-900 placeholder-slate-400 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-cyan-200 dark:placeholder-slate-600 dark:focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    aria-label={showToken ? 'Hide admin token' : 'Show admin token'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-gradient-to-r from-cyan-600 to-amber-500 py-3 text-sm font-semibold text-white shadow-md shadow-cyan-500/15 transition hover:brightness-110 disabled:opacity-50 dark:from-cyan-400 dark:to-amber-400 dark:text-slate-950"
              >
                {busy ? 'Verifying Token…' : 'Open SuperLobster Shell →'}
              </button>

              <p className="text-center font-mono text-[11px] text-slate-500 dark:text-slate-500">
                20-minute volatile HttpOnly cookie · Zero access to hu- ClawKeys or photo pixels
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
