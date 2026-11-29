/**
 * SuperLobster Control-Plane Context (`SuperLobsterContext.tsx`)
 *
 * Strictly isolated from user `AuthContext`: authenticates via `HttpOnly` cookie
 * (`hc_admin_session`) using `credentials: 'include'` and detects `503 ADMIN_DISABLED`.
 */

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface AdminEnvelope<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export class AdminApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface SuperLobsterContextValue {
  checking: boolean;
  authenticated: boolean;
  disabled: boolean;
  adminFetch: <T>(path: string, init?: RequestInit) => Promise<T>;
  verify: () => Promise<void>;
  login: (token: string) => Promise<void>;
  logout: () => Promise<void>;
}

const SuperLobsterContext = createContext<SuperLobsterContextValue | null>(null);

export function SuperLobsterProvider({ children }: { children: React.ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [disabled, setDisabled] = useState(false);

  const adminFetch = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(path, {
      ...init,
      headers,
      credentials: 'include',
    });

    const json = (await res.json().catch(() => ({}))) as AdminEnvelope<T>;

    if (res.status === 503 || json.error === 'ADMIN_DISABLED') {
      setDisabled(true);
      setAuthenticated(false);
      throw new AdminApiError(
        503,
        'ADMIN_DISABLED',
        json.message ?? 'SuperLobster panel is sealed: ADMIN_TOKEN not configured.',
      );
    }

    if (res.status === 401) {
      setAuthenticated(false);
      throw new AdminApiError(
        401,
        json.error ?? 'ADMIN_UNAUTHORIZED',
        json.message ?? 'SuperLobster session expired.',
      );
    }

    if (!res.ok || !json.success) {
      throw new AdminApiError(
        res.status,
        json.error ?? 'ADMIN_ERROR',
        json.message ?? `Request failed (${res.status})`,
      );
    }

    return json.data as T;
  }, []);

  const verify = useCallback(async () => {
    setChecking(true);
    try {
      await adminFetch<{ authenticated: boolean }>('/api/admin/verify');
      setDisabled(false);
      setAuthenticated(true);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 503) {
        setDisabled(true);
      } else {
        setDisabled(false);
      }
      setAuthenticated(false);
    } finally {
      setChecking(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void verify();
  }, [verify]);

  const login = useCallback(
    async (token: string) => {
      await adminFetch<{ authenticated: boolean; expiresAt: number }>('/api/admin/auth', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      setDisabled(false);
      setAuthenticated(true);
    },
    [adminFetch],
  );

  const logout = useCallback(async () => {
    try {
      await adminFetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // Clear local panel state regardless
    } finally {
      setAuthenticated(false);
    }
  }, [adminFetch]);

  return (
    <SuperLobsterContext.Provider
      value={{ checking, authenticated, disabled, adminFetch, verify, login, logout }}
    >
      {children}
    </SuperLobsterContext.Provider>
  );
}

export function useSuperLobster(): SuperLobsterContextValue {
  const ctx = useContext(SuperLobsterContext);
  if (!ctx) throw new Error('useSuperLobster must be used within SuperLobsterProvider');
  return ctx;
}
