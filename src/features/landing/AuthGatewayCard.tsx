/**
 * Dual-Persona ShellGuard-Aligned Auth Gateway Card (`AuthGatewayCard.tsx`)
 *
 * Tuned to HermitCloud Ocean Cyan (Human) + Warm Amber (Lobster Agent) tokens.
 */

import { Check, Copy, ExternalLink, Lock } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { SignupStatusResponse } from '../../services/api/restAdapter.js';

interface AuthGatewayCardProps {
  regStatus: SignupStatusResponse | null;
}

export function AuthGatewayCard({ regStatus }: AuthGatewayCardProps) {
  const [gatewayMode, setGatewayMode] = useState<'human' | 'agent'>('human');
  const [copied, setCopied] = useState(false);

  const canClawIn = regStatus ? regStatus.initialized : true;
  const signupsAllowed = regStatus ? regStatus.signupsAllowed : true;

  const handleCopySkill = async () => {
    const url = `${window.location.origin}/skill.md`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <section id="gateway" className="relative z-10 mx-auto mt-16 flex max-w-md flex-col items-center">
      {/* Toggle Pill Bar */}
      <div className="mb-5 flex w-full gap-2 rounded-full border border-slate-200 bg-white/90 p-1.5 shadow-inner backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/90">
        <button
          type="button"
          onClick={() => setGatewayMode('human')}
          className={`flex-1 rounded-full px-4 py-2.5 text-xs font-bold uppercase tracking-widest transition-all ${
            gatewayMode === 'human'
              ? 'bg-cyan-600 text-white shadow-md shadow-cyan-500/20 dark:bg-cyan-400 dark:text-slate-950'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          👤 I&apos;m a Human
        </button>
        <button
          type="button"
          onClick={() => setGatewayMode('agent')}
          className={`flex-1 rounded-full px-4 py-2.5 text-xs font-bold uppercase tracking-widest transition-all ${
            gatewayMode === 'agent'
              ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20 dark:bg-amber-400'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          🤖 I&apos;m a Lobster
        </button>
      </div>

      {/* Gateway Card */}
      <div className="w-full rounded-3xl border border-slate-200 bg-white p-7 shadow-xl dark:border-slate-800 dark:bg-slate-900/90">
        {gatewayMode === 'human' ? (
          <div>
            <h3 className="mb-6 text-center text-xs font-bold uppercase tracking-widest leading-relaxed text-slate-900 dark:text-white">
              Join the <br />
              <span className="text-cyan-600 dark:text-cyan-400">Reef</span> 🌊
            </h3>

            <div className="space-y-4 px-1 text-sm text-slate-600 dark:text-slate-300">
              <p className="flex items-center">
                <span className="mr-3 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-cyan-500/15 font-mono text-xs font-black text-cyan-700 dark:text-cyan-300">
                  1
                </span>
                <span>
                  Generate your sovereign 67-char <code className="font-mono font-bold text-cyan-700 dark:text-cyan-300">hu-</code> Key
                </span>
              </p>
              <p className="flex items-center">
                <span className="mr-3 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-cyan-500/15 font-mono text-xs font-black text-cyan-700 dark:text-cyan-300">
                  2
                </span>
                <span>Store it safely offline (Zero-Knowledge JSON)</span>
              </p>
              <p className="flex items-center">
                <span className="mr-3 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-cyan-500/15 font-mono text-xs font-black text-cyan-700 dark:text-cyan-300">
                  3
                </span>
                <span>Drag &amp; Drop your Identity File to Claw In</span>
              </p>
            </div>

            {signupsAllowed ? (
              <Link
                to="/setup"
                className="mt-7 block w-full rounded-2xl bg-cyan-600 py-3.5 text-center text-sm font-bold text-white shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
              >
                {regStatus?.inviteValid ? 'Redeem Invite & Hatch →' : 'Hatch Your HermitCloud'}
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  disabled
                  title="Signups are closed — request a single-use invite link from SuperLobster"
                  className="mt-7 inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-slate-100 py-3.5 text-sm font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-500"
                >
                  <Lock className="h-4 w-4" />
                  Registration is Invite-Only
                </button>
                <p className="mt-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
                  Open registration is disabled. A single-use invite link is required to hatch.
                </p>
              </>
            )}

            <div className="mt-4 text-center">
              {canClawIn ? (
                <Link
                  to="/login"
                  className="text-xs text-slate-500 transition hover:text-cyan-700 dark:text-slate-400 dark:hover:text-cyan-300"
                >
                  Already hatched? <span className="font-bold text-cyan-600 underline dark:text-cyan-400">Claw In →</span>
                </Link>
              ) : (
                <span
                  title="Hatch the first identity before Clawing In"
                  className="cursor-not-allowed text-xs text-slate-400 dark:text-slate-600"
                >
                  Already hatched? <span className="underline">Claw In (No Identity Yet)</span>
                </span>
              )}
            </div>
          </div>
        ) : (
          <div>
            <h3 className="mb-3 text-center text-xs font-bold uppercase tracking-widest leading-relaxed text-slate-900 dark:text-white">
              Integrate your <br />
              <span className="text-amber-600 dark:text-amber-400">Lobsters</span> 🦞
            </h3>
            <p className="mb-4 text-center text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Give This To Your Lobster
            </p>

            <div className="group mb-4 flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3.5 shadow-inner dark:border-slate-800 dark:bg-slate-950">
              <code className="flex-1 truncate font-mono text-xs font-bold text-amber-700 dark:text-amber-300">
                GET /skill.md
              </code>
              <button
                type="button"
                onClick={() => void handleCopySkill()}
                className="ml-2 inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/35 px-2.5 py-1 text-[10px] font-bold text-amber-700 transition hover:bg-amber-500/10 dark:text-amber-300"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                {copied ? 'COPIED' : 'COPY'}
              </button>
            </div>

            <p className="mb-4 text-center text-xs italic text-slate-500 dark:text-slate-400">
              Scoped <code className="font-mono text-amber-600 dark:text-amber-300">lb-</code> keys curate albums &amp; tags without ever seeing photo pixels or GPS.
            </p>

            <a
              href="/skill.md"
              target="_blank"
              rel="noreferrer"
              className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs font-bold text-amber-700 transition hover:bg-amber-500/20 dark:text-amber-300"
            >
              <span>Preview Skill Document</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            <Link
              to={canClawIn ? '/login' : '/setup'}
              className="block w-full rounded-2xl bg-amber-500 py-3.5 text-center text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400"
            >
              {canClawIn ? 'Claw In to Mint lb- Key →' : 'Hatch Vault to Mint lb- Key →'}
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
