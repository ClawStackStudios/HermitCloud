/**
 * Captures `?invite=...` once on mount, caches it in sessionStorage so navigating
 * `/` → `/setup` preserves it cleanly, and scrubs the token from browser URL/history.
 */

const PENDING_INVITE_KEY = 'hc_pending_invite';

export function captureInviteToken(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('invite')?.trim();
    if (raw) {
      sessionStorage.setItem(PENDING_INVITE_KEY, raw);
      params.delete('invite');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
      return raw;
    }
    return sessionStorage.getItem(PENDING_INVITE_KEY);
  } catch {
    return null;
  }
}

export function clearPendingInviteToken(): void {
  try {
    sessionStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // Ignore storage restriction
  }
}
