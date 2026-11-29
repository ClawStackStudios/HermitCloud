/**
 * SuperLobster Runtime Settings Tab (`SuperLobsterSettings.tsx`)
 */

import { CheckCircle2, Lock, Save } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSuperLobster } from './SuperLobsterContext.js';

interface SettingsState {
  allow_signups: boolean;
  default_user_quota_gb: number;
  audit_retention_days: number;
  uptime_retention_days: number;
  backup_enabled: boolean;
  backup_interval_minutes: number;
  backup_retention_count: number;
  disableSignupsEnforced: boolean;
}

const QUOTA_PRESETS = [10, 50, 100, 250, 500];

export function SuperLobsterSettings() {
  const { adminFetch } = useSuperLobster();
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await adminFetch<SettingsState>('/api/admin/settings');
      setSettings(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSavedBanner(false);
    try {
      const updated = await adminFetch<SettingsState>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          ...(settings.disableSignupsEnforced ? {} : { allow_signups: settings.allow_signups }),
          default_user_quota_gb: settings.default_user_quota_gb,
          audit_retention_days: settings.audit_retention_days,
          uptime_retention_days: settings.uptime_retention_days,
          backup_enabled: settings.backup_enabled,
          backup_interval_minutes: settings.backup_interval_minutes,
          backup_retention_count: settings.backup_retention_count,
        }),
      });
      setSettings(updated);
      setSavedBanner(true);
      window.setTimeout(() => setSavedBanner(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !settings) {
    return <div className="py-12 text-center text-xs text-slate-500">Loading settings…</div>;
  }

  if (!settings) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Instance Policies &amp; Quotas
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Persisted in <code className="font-mono">system_settings</code> · Env overrides stay visible
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-600 to-amber-500 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50 dark:from-cyan-400 dark:to-amber-400 dark:text-slate-950"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving…' : 'Save Settings'}
        </button>
      </div>

      {savedBanner && (
        <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />
          Settings saved to SQLite.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Registration &amp; Identity Gate
          </h3>

          <div className="mt-4 flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                Allow Public Signups
                {settings.disableSignupsEnforced && (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                    <Lock className="h-2.5 w-2.5" />
                    .env Locked
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {settings.disableSignupsEnforced
                  ? 'DISABLE_SIGNUPS=true in .env forces Invite-Only mode for all accounts after Genesis #1.'
                  : 'Allow visitors on /setup to hatch their own sovereign hu- identity without an invite.'}
              </p>
            </div>
            <input
              type="checkbox"
              disabled={settings.disableSignupsEnforced}
              checked={settings.disableSignupsEnforced ? false : settings.allow_signups}
              onChange={(e) => setSettings({ ...settings, allow_signups: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-cyan-600 disabled:cursor-not-allowed"
            />
          </div>

          <div className="mt-5">
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
              Default New User Quota (GB)
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {QUOTA_PRESETS.map((gb) => (
                <button
                  key={gb}
                  type="button"
                  onClick={() => setSettings({ ...settings, default_user_quota_gb: gb })}
                  className={`rounded-xl border px-3 py-1.5 font-mono text-xs transition ${
                    settings.default_user_quota_gb === gb
                      ? 'border-cyan-500 bg-cyan-500/15 font-semibold text-cyan-700 dark:text-cyan-300'
                      : 'border-slate-300 text-slate-600 hover:border-cyan-500/50 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  {gb} GB
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Telemetry &amp; Scheduled SQLite Backups
          </h3>

          <div className="mt-4 space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400">
                  Audit Retention (days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={settings.audit_retention_days}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      audit_retention_days: Math.max(1, Number(e.target.value) || 30),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400">
                  Uptime Retention (days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={settings.uptime_retention_days}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      uptime_retention_days: Math.max(1, Number(e.target.value) || 90),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  Enable Automatic DB Snapshots
                </div>
                <div className="text-[11px] text-slate-500">
                  Writes online <code className="font-mono">.backup()</code> snapshots under <code className="font-mono">data/backups/</code>
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.backup_enabled}
                onChange={(e) => setSettings({ ...settings, backup_enabled: e.target.checked })}
                className="h-4 w-4 accent-cyan-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400">
                  Backup Interval (minutes)
                </label>
                <input
                  type="number"
                  min={15}
                  max={43200}
                  value={settings.backup_interval_minutes}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      backup_interval_minutes: Math.max(15, Number(e.target.value) || 1440),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400">
                  Keep Snapshot Count
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={settings.backup_retention_count}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      backup_retention_count: Math.max(1, Number(e.target.value) || 7),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
