/**
 * SuperLobster Transport & TLS Management Tab (`TlsManagementTab.tsx`)
 *
 * Displays active TLS protocol, mode (Self-Signed / BYO / Disabled for Cloudflare Tunnel),
 * SHA-256 fingerprint, SAN list, public `cert.pem` download, and confirmation-gated rotation.
 */

import { AlertTriangle, Check, Copy, Download, RefreshCw, Shield, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSuperLobster } from './SuperLobsterContext.js';

export interface TlsStatusPayload {
  enabled: boolean;
  active: boolean;
  protocol: string;
  port: number;
  mode: 'BYO_CERT' | 'SELF_SIGNED' | 'DISABLED';
  fingerprint: string | null;
  expiresAt: string | null;
  subjectAltNames: string[];
  certPath: string | null;
}

export function TlsManagementTab() {
  const { adminFetch } = useSuperLobster();
  const [status, setStatus] = useState<TlsStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminFetch<TlsStatusPayload>('/api/admin/tls/status');
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load TLS status');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCopyFingerprint = async () => {
    if (!status?.fingerprint) return;
    try {
      await navigator.clipboard.writeText(status.fingerprint);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleRegenerate = async () => {
    setRotating(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await adminFetch<TlsStatusPayload>('/api/admin/tls/generate', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setStatus(updated);
      setConfirmRotate(false);
      setNotice('Self-signed certificate regenerated and hot-reloaded. Browsers and mobile clients will need to accept the new fingerprint.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to regenerate TLS certificate');
    } finally {
      setRotating(false);
    }
  };

  if (loading && !status) {
    return <div className="py-12 text-center text-sm text-slate-500">Inspecting transport encryption state…</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Transport &amp; TLS 1.3 Certificates
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Persistent EC P-256 self-signed HTTPS or Bring-Your-Own certs · Set <code className="font-mono">TLS_ENABLED=false</code> for Cloudflare Tunnel
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:border-cyan-500/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {status && !status.enabled && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1 text-xs">
              <div className="font-display text-sm font-bold text-amber-900 dark:text-amber-200">
                Native TLS Disabled (Plain HTTP on Port {status.port})
              </div>
              <p className="text-amber-800/90 dark:text-amber-200/80">
                <code className="font-mono">TLS_ENABLED=false</code> is active. This is the expected mode when terminating TLS externally via a Cloudflare Tunnel, Caddy, Nginx, or Traefik reverse proxy (pair with <code className="font-mono">TRUST_PROXY=true</code>).
              </p>
            </div>
          </div>
        </div>
      )}

      {status && status.enabled && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
                {status.mode === 'BYO_CERT' ? (
                  <Shield className="h-4 w-4 text-amber-500 dark:text-amber-300" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                )}
                Active HTTPS Listener ({status.protocol})
              </h3>
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                {status.mode === 'BYO_CERT' ? 'BYO CERT' : 'SELF-SIGNED'}
              </span>
            </div>

            <dl className="mt-4 divide-y divide-slate-100 text-xs dark:divide-slate-800">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Listen Port</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100">{status.port}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Protocol Floor</dt>
                <dd className="font-mono text-cyan-700 dark:text-cyan-300">{status.protocol}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Expires</dt>
                <dd className="font-mono text-slate-800 dark:text-slate-200">
                  {status.expiresAt ? new Date(status.expiresAt).toLocaleDateString() : 'Unknown'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="shrink-0 text-slate-500 dark:text-slate-400">Certificate Path</dt>
                <dd className="truncate font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  {status.certPath ?? '—'}
                </dd>
              </div>
            </dl>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              {status.fingerprint && (
                <a
                  href="/api/admin/tls/cert"
                  download="hermitcloud-cert.pem"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-300"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download cert.pem
                </a>
              )}

              {status.mode === 'SELF_SIGNED' && !confirmRotate && (
                <button
                  type="button"
                  onClick={() => setConfirmRotate(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-500/20 dark:text-amber-300"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Regenerate Cert
                </button>
              )}
            </div>

            {status.mode === 'SELF_SIGNED' && confirmRotate && (
              <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
                <p className="font-semibold text-amber-900 dark:text-amber-200">
                  Rotate self-signed certificate now?
                </p>
                <p className="mt-1 text-amber-800/90 dark:text-amber-200/80">
                  The live HTTPS context reloads immediately without restarting the container, and existing browsers must accept the new fingerprint once.
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={rotating}
                    onClick={() => void handleRegenerate()}
                    className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60"
                  >
                    {rotating ? 'Regenerating…' : 'Confirm Rotate'}
                  </button>
                  <button
                    type="button"
                    disabled={rotating}
                    onClick={() => setConfirmRotate(false)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  SHA-256 Certificate Fingerprint
                </h3>
                {status.fingerprint && (
                  <button
                    type="button"
                    onClick={() => void handleCopyFingerprint()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-cyan-500/50 dark:border-slate-700 dark:text-slate-200"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                )}
              </div>
              <div className="mt-2.5 break-all rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-cyan-300">
                {status.fingerprint ?? 'Certificate not yet initialized'}
              </div>
            </div>

            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Subject Alternative Names ({status.subjectAltNames.length})
              </h3>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {status.subjectAltNames.length === 0 ? (
                  <span className="text-xs text-slate-500">None detected</span>
                ) : (
                  status.subjectAltNames.map((san) => (
                    <span
                      key={san}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
                    >
                      {san}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
