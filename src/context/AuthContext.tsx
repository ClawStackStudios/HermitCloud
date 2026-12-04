/**
 * HermitCloud Zero-Knowledge Session & Retract Auto-Lock Context
 *
 * Security Invariants:
 * - Plaintext `huKey` and derived `shellKey` exist ONLY in React memory.
 * - Locking (`retract`) or logging out immediately purges key handles and
 *   revokes 100% of cached decrypted `blob:` URLs via `globalThumbnailCache.clearAll()`.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { globalThumbnailCache } from '../lib/cache/thumbnailUrlCache.js';
import { sha256Hex } from '../lib/crypto/keyGen.js';
import { type ShellKey, deriveShellKey } from '../lib/crypto/shellCryption.js';
import { restApi, setOnUnauthorized, setRestBearerToken } from '../services/api/restAdapter.js';

export interface SessionUser {
  uuid: string;
  username: string;
  displayName: string;
  avatarData: string;
  trashRetentionDays: 30 | 60 | 90;
  quotaBytes: number;
  usedBytes: number;
  createdAt?: string;
}

interface AuthContextValue {
  isAuthenticated: boolean;
  user: SessionUser | null;
  huKey: string | null;
  shellKey: ShellKey | null;
  retractMinutes: number;
  setRetractMinutes: (mins: number) => void;
  loginWithClawKey: (huKey: string) => Promise<void>;
  completeHatchedSession: (params: {
    uuid: string;
    username: string;
    huKey: string;
    displayName?: string;
    inviteToken?: string;
  }) => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (payload: {
    displayName?: string;
    avatarData?: string;
    trashRetentionDays?: 30 | 60 | 90;
  }) => Promise<void>;
  retractVault: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const RETRACT_STORAGE_KEY = 'hermitcloud_retract_mins';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [huKey, setHuKey] = useState<string | null>(null);
  const [shellKey, setShellKey] = useState<ShellKey | null>(null);
  const [retractMinutes, setRetractMinutesState] = useState<number>(() => {
    const saved = Number.parseInt(localStorage.getItem(RETRACT_STORAGE_KEY) ?? '30', 10);
    return Number.isFinite(saved) && saved >= 0 ? saved : 30;
  });

  const idleTimerRef = useRef<number | null>(null);

  const purgeMemoryState = useCallback(() => {
    setRestBearerToken(null);
    setUser(null);
    setHuKey(null);
    setShellKey(null);
    globalThumbnailCache.clearAll();
  }, []);

  const retractVault = useCallback(async () => {
    try {
      await restApi.logout();
    } catch {
      // Ignore network errors when locking locally
    } finally {
      purgeMemoryState();
    }
  }, [purgeMemoryState]);

  useEffect(() => {
    setOnUnauthorized(() => purgeMemoryState());
    return () => setOnUnauthorized(null);
  }, [purgeMemoryState]);

  const setRetractMinutes = useCallback((mins: number) => {
    setRetractMinutesState(mins);
    localStorage.setItem(RETRACT_STORAGE_KEY, String(mins));
  }, []);

  // Inactivity Retract timer
  useEffect(() => {
    if (!shellKey || retractMinutes <= 0) return;

    const resetTimer = () => {
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        void retractVault();
      }, retractMinutes * 60_000);
    };

    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    for (const ev of events) window.addEventListener(ev, resetTimer, { passive: true });
    resetTimer();

    return () => {
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      for (const ev of events) window.removeEventListener(ev, resetTimer);
    };
  }, [shellKey, retractMinutes, retractVault]);

  const refreshProfile = useCallback(async () => {
    const me = await restApi.getMe();
    setUser({
      uuid: me.uuid,
      username: me.username,
      displayName: me.displayName ?? '',
      avatarData: me.avatarData ?? '',
      trashRetentionDays: me.trashRetentionDays ?? 30,
      usedBytes: me.usedBytes,
      quotaBytes: me.quotaBytes,
      createdAt: me.createdAt,
    });
  }, []);

  const updateProfile = useCallback(
    async (payload: { displayName?: string; avatarData?: string; trashRetentionDays?: 30 | 60 | 90 }) => {
      const updated = await restApi.updateProfile(payload);
      setUser((prev) =>
        prev
          ? {
              ...prev,
              displayName: updated.displayName,
              avatarData: updated.avatarData,
              trashRetentionDays: updated.trashRetentionDays ?? prev.trashRetentionDays,
            }
          : prev,
      );
    },
    [],
  );

  const loginWithClawKey = useCallback(async (rawHuKey: string) => {
    const cleanKey = rawHuKey.trim();
    const keyHash = await sha256Hex(cleanKey);
    const session = await restApi.exchangeToken(keyHash);
    if (session.actorType !== 'human') {
      throw new Error('Web UI requires a human hu- ClawKey (lb- LobsterKeys are API-only)');
    }
    const derived = await deriveShellKey(cleanKey, session.user.uuid);
    setRestBearerToken(session.token);
    setHuKey(cleanKey);
    setShellKey(derived);

    const me = await restApi.getMe();
    setUser({
      uuid: me.uuid,
      username: me.username,
      displayName: me.displayName ?? '',
      avatarData: me.avatarData ?? '',
      trashRetentionDays: me.trashRetentionDays ?? 30,
      usedBytes: me.usedBytes,
      quotaBytes: me.quotaBytes,
      createdAt: me.createdAt,
    });
  }, []);

  const completeHatchedSession = useCallback(
    async (params: {
      uuid: string;
      username: string;
      huKey: string;
      displayName?: string;
      inviteToken?: string;
    }) => {
      const keyHash = await sha256Hex(params.huKey);
      await restApi.registerOwner({
        uuid: params.uuid,
        username: params.username,
        keyHash,
        displayName: params.displayName,
        inviteToken: params.inviteToken,
      });
      await loginWithClawKey(params.huKey);
    },
    [loginWithClawKey],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      isAuthenticated: Boolean(user && shellKey && huKey),
      user,
      huKey,
      shellKey,
      retractMinutes,
      setRetractMinutes,
      loginWithClawKey,
      completeHatchedSession,
      refreshProfile,
      updateProfile,
      retractVault,
    }),
    [
      user,
      huKey,
      shellKey,
      retractMinutes,
      setRetractMinutes,
      loginWithClawKey,
      completeHatchedSession,
      refreshProfile,
      updateProfile,
      retractVault,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
