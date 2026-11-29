/**
 * Public Front Door (`LandingPage.tsx`)
 *
 * CaraBase-proven structure adapted to HermitCloud invariants:
 * - Always public at `/` (flips primary CTAs to `/photos` when unlocked)
 * - Displays live Registration Gate status (`/api/auth/status`)
 */

import {
  Bot,
  CalendarDays,
  CheckCircle2,
  Container,
  KeyRound,
  Lock,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.js';
import { ThemeToggle } from '../../context/ThemeContext.js';
import { captureInviteToken } from '../../lib/inviteUrl.js';
import { type SignupStatusResponse, restApi } from '../../services/api/restAdapter.js';
import { AuthGatewayCard } from './AuthGatewayCard.js';

export function LandingPage() {
  const { isAuthenticated } = useAuth();
  const [regStatus, setRegStatus] = useState<SignupStatusResponse | null>(null);

  useEffect(() => {
    const inviteToken = captureInviteToken(window.location.search);
    restApi
      .getSignupStatus(inviteToken ?? undefined)
      .then((s) => setRegStatus(s))
      .catch(() => setRegStatus(null));
  }, []);

  const canClawIn = regStatus ? regStatus.initialized : true;
  const signupsAllowed = regStatus ? regStatus.signupsAllowed : true;

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-slate-50 text-slate-900 transition-colors dark:bg-[#0f1419] dark:text-[#faf8f6]">
      <div className="pointer-events-none absolute top-0 left-1/2 z-0 h-[480px] w-[960px] -translate-x-1/2 bg-gradient-to-b from-cyan-500/10 via-amber-500/5 to-transparent blur-[120px]" />
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-amber-500 font-display text-lg font-bold text-slate-950 shadow-lg shadow-cyan-500/20">
              🐚
            </div>
            <div>
              <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                HermitCloud
              </span>
              <span className="ml-2 hidden rounded-md border border-cyan-500/30 bg-cyan-50 px-2 py-0.5 font-mono text-[11px] text-cyan-700 sm:inline-block dark:bg-cyan-500/10 dark:text-cyan-300">
                ClawStack Studios©™
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <ThemeToggle />
            {isAuthenticated ? (
              <Link
                to="/photos"
                className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
              >
                Open Photo Vault →
              </Link>
            ) : (
              <>
                {canClawIn ? (
                  <Link
                    to="/login"
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                  >
                    Claw In
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled
                    title="Hatch the first identity before Clawing In"
                    className="cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-4 py-2 text-sm font-medium text-slate-400 opacity-60 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-600"
                  >
                    Claw In
                  </button>
                )}

                {signupsAllowed ? (
                  <Link
                    to="/setup"
                    className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
                  >
                    Hatch Identity →
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled
                    title="Signups are closed — request a single-use invite link from SuperLobster"
                    className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-200/70 px-4 py-2 text-sm font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-500"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Invite Only
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10 sm:py-16">
        <section className="flex flex-col items-center text-center">
          <div className="mb-8 w-full max-w-lg sm:max-w-xl md:max-w-2xl">
            <div className="aspect-[16/9] w-full overflow-hidden rounded-[24px] border border-slate-200/80 bg-gradient-to-br from-cyan-500/45 via-sky-400/25 to-amber-500/45 p-2 shadow-2xl shadow-cyan-500/15 sm:rounded-[32px] dark:border-slate-800">
              <img
                src="/assets/hermitcloud-logo.jpg"
                alt="HermitCloud©™ — Zero-Knowledge Sovereign Photo & Video Vault"
                className="h-full w-full rounded-[18px] bg-[#f6f4ef] object-cover shadow-inner sm:rounded-[24px]"
              />
            </div>
          </div>

          <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-1.5 font-mono text-xs text-cyan-700 shadow-xs dark:border-slate-800 dark:bg-slate-900/90 dark:text-cyan-300">
            <span>Self-Hosted</span>
            <span className="text-slate-400 dark:text-slate-600">·</span>
            <span>SQLite + Encrypted Blobs</span>
            <span className="text-slate-400 dark:text-slate-600">·</span>
            <span>Zero Machine Learning</span>
            <span className="text-slate-400 dark:text-slate-600">·</span>
            <span>ClawKeys©™</span>
          </div>

          <h1 className="mx-auto mt-6 max-w-3xl font-display text-4xl font-bold tracking-tight text-slate-900 sm:text-6xl dark:text-white">
            Your Memories. Your Keys.{' '}
            <span className="bg-gradient-to-r from-cyan-600 via-sky-500 to-amber-500 bg-clip-text text-transparent dark:from-cyan-300 dark:via-sky-400 dark:to-amber-300">
              Zero Cloud Surveillance.
            </span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg dark:text-slate-400">
            Old-school chronological photo storage (
            <code className="text-slate-900 dark:text-slate-200">Year → Month → Day</code>) powered by client-side{' '}
            <strong className="text-slate-900 dark:text-slate-200">ShellCryption©™</strong>. No Python ML daemons
            scanning faces, no Postgres bloat — one Docker container, encrypted chunks on disk, and optional{' '}
            <code className="text-amber-600 dark:text-amber-300">lb-</code> LobsterKeys when you want agents to curate
            albums.
          </p>

          {regStatus?.inviteValid && (
            <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-4 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Single-Use Invite Verified{regStatus.inviteLabel ? ` · ${regStatus.inviteLabel}` : ''}
            </div>
          )}

          <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
            {isAuthenticated ? (
              <Link
                to="/photos"
                className="rounded-2xl bg-cyan-600 px-7 py-3.5 text-sm font-semibold text-white shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
              >
                Enter Timeline →
              </Link>
            ) : !signupsAllowed ? (
              <>
                <Link
                  to="/login"
                  className="rounded-2xl bg-cyan-600 px-7 py-3.5 text-sm font-semibold text-white shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
                >
                  Claw In →
                </Link>
                <button
                  type="button"
                  disabled
                  title="Signups are disabled — request a single-use invite link from your operator"
                  className="inline-flex cursor-not-allowed items-center gap-2 rounded-2xl border border-slate-300 bg-slate-200/70 px-6 py-3.5 text-sm font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-500"
                >
                  <Lock className="h-4 w-4" />
                  Invite Only
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/setup"
                  className="rounded-2xl bg-cyan-600 px-7 py-3.5 text-sm font-semibold text-white shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
                >
                  {regStatus?.inviteValid ? 'Redeem Invite & Hatch Identity →' : 'Hatch Your Identity →'}
                </Link>
                {canClawIn ? (
                  <Link
                    to="/login"
                    className="rounded-2xl border border-slate-300 bg-white px-7 py-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                  >
                    Claw In with Identity JSON
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => document.getElementById('keys')?.scrollIntoView({ behavior: 'smooth' })}
                    className="inline-flex items-center gap-2 rounded-2xl border border-slate-300 bg-white px-7 py-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                  >
                    <KeyRound className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                    How Keys Work
                  </button>
                )}
              </>
            )}
          </div>
        </section>

        <AuthGatewayCard regStatus={regStatus} />

        <section id="keys" className="mt-20 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              icon: CalendarDays,
              title: 'Year · Month · Day Clarity',
              body: 'Pure Google Photos / Immich justified aspect-ratio rows and fast right-edge time scrubbing — preserving camera wall-clock dates and Takeout JSON sidecars.',
            },
            {
              icon: ShieldCheck,
              title: 'HC-STREAM-v1 Chunked Crypto',
              body: 'Every photo and video gets its own 256-bit FEK wrapped under your hu- key, streamed in 4 MB AES-GCM-256 chunks with zero server pixel visibility.',
            },
            {
              icon: Sparkles,
              title: 'Zero Machine Learning Ever',
              body: 'No facial biometrics, no CLIP embeddings, no GPU RAM burn. "On This Day" memories and camera/tag discovery run on pure deterministic calendar math.',
            },
            {
              icon: Bot,
              title: 'Scoped lb- LobsterKeys',
              body: 'Invite autonomous agents to organize Layer-2 albums and tags without exposing a single pixel, GPS coordinate, or FEK. Never mint one if you do not want agents.',
            },
            {
              icon: Share2,
              title: 'Fragment-Key Public Shares',
              body: 'Share single photos or whole albums via /s/:token#secret where the decryption key stays strictly in the URL #fragment and GPS strips out by default.',
            },
            {
              icon: Container,
              title: 'One Container · Bind-Mount Pure',
              body: 'Node 20 + SQLite + sharded ciphertext blobs under a single ./data volume. PUID/PGID ready for Unraid and Linux home servers.',
            },
          ].map((card) => (
            <div
              key={card.title}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-cyan-500/40 dark:border-slate-800/90 dark:bg-slate-900/60 dark:hover:border-slate-700"
            >
              <card.icon className="h-6 w-6 text-cyan-600 dark:text-cyan-400" />
              <h2 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-white">{card.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{card.body}</p>
            </div>
          ))}
        </section>

        <section className="mt-20 grid gap-6 rounded-3xl border border-slate-200 bg-white p-8 shadow-xs lg:grid-cols-2 dark:border-slate-800 dark:bg-slate-900/50">
          <div>
            <div className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-amber-600 dark:text-amber-300">
              <KeyRound className="h-4 w-4" />
              ClawStack Key Hierarchy
            </div>
            <h2 className="mt-3 font-display text-2xl font-bold text-slate-900 dark:text-white">
              The server is a cipher-keeper, never a key-holder.
            </h2>
            <div className="mt-5 space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
                <span>
                  <code className="text-cyan-700 dark:text-cyan-300">hu-</code> <strong>ClawKey</strong>: 67-char root
                  identity + HKDF seed. Downloaded once as JSON; server stores only{' '}
                  <code className="text-slate-900 dark:text-slate-200">SHA-256(hu-)</code>.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  <code className="text-amber-600 dark:text-amber-300">lb-</code> <strong>LobsterKey</strong>:
                  Revocable, rate-limited agent credential scoped strictly to Layer-2 album & tag curation.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  <code className="text-emerald-700 dark:text-emerald-300">api-</code> <strong>Session Bearer</strong>:
                  Short-lived token hashed at rest in SQLite, purged immediately on Retract lock.
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-900 p-5 font-mono text-xs leading-relaxed text-slate-300 dark:border-slate-800 dark:bg-slate-950">
            <div className="mb-2 text-slate-400 dark:text-slate-500"># One-Command Self-Hosted Deployment</div>
            <pre className="overflow-x-auto text-cyan-200">{`services:
  hermitcloud:
    build: .
    ports:
      - "6767:6767"
    environment:
      - PUID=99
      - PGID=100
      - DB_ENCRYPTION_KEY=\${DB_ENCRYPTION_KEY}
    volumes:
      - ./data:/app/data`}</pre>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 py-8 text-center font-mono text-xs text-slate-500 dark:border-slate-900">
        HermitCloud v0.1.0 · ClawStack Studios©™ · AGPL-3.0 · Zero-Knowledge Sovereign Photos
      </footer>
    </div>
  );
}
