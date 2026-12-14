/**
 * Sovereign Human Auth Gateway Card (`AuthGatewayCard.tsx`)
 *
 * Tuned to HermitCloud Ocean Cyan tokens.
 */

import { Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { SignupStatusResponse } from '../../services/api/restAdapter.js';

interface AuthGatewayCardProps {
  regStatus: SignupStatusResponse | null;
}

export function AuthGatewayCard({ regStatus }: AuthGatewayCardProps) {
  const canClawIn = regStatus ? regStatus.initialized : true;
  const signupsAllowed = regStatus ? regStatus.signupsAllowed : true;

  return (
    <section id="gateway" className="relative z-10 mx-auto mt-16 flex max-w-md flex-col items-center">
      <div className="w-full rounded-3xl border border-slate-200 bg-white p-7 shadow-xl dark:border-slate-800 dark:bg-slate-900/90">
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
      </div>
    </section>
  );
}
