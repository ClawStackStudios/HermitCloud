/**
 * HermitCloud Centralized REST Adapter
 *
 * Unwraps `{ success: true, data: T }` envelopes and propagates structured
 * errors for all UI components.
 */

export interface AssetRecord {
  id: string;
  mediaKind: 'image' | 'video';
  width: number;
  height: number;
  durationMs: number;
  sizeBytes: number;
  capturedAtMs: number;
  capturedYear: number;
  capturedMonth: number;
  capturedDay: number;
  fileName: string;
  mimeType: string;
  cameraLabel: string;
  tags: string[];
  isFavorite: boolean;
  archivedAt: string | null;
  trashedAt: string | null;
  createdAt: string;
  updatedAt: string;
  origBlobId: string | null;
  thumbBlobId: string | null;
  wrappedFek: string | null;
  privateExif: string | null;
}

export interface TimelineYearBucket {
  year: number;
  count: number;
  months: Array<{
    month: number;
    count: number;
    days: Array<{ day: number; count: number }>;
  }>;
}

export interface TimelineHierarchyResponse {
  years: TimelineYearBucket[];
  summary: {
    libraryCount: number;
    favoritesCount: number;
    archiveCount: number;
    trashCount: number;
    totalBytes: number;
  };
}

export interface AlbumRecord {
  id: string;
  title: string;
  description: string;
  coverAssetId: string | null;
  assetCount: number;
  minCapturedAtMs: number | null;
  maxCapturedAtMs: number | null;
  createdByActor: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShareRecord {
  id: string;
  token: string;
  kind: 'asset' | 'album';
  targetId: string;
  titlePublic: string;
  includeExif: boolean;
  itemCount: number;
  viewCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface LobsterKeyRecord {
  id: string;
  name: string;
  keyFingerprint: string;
  permissions: {
    canRead: boolean;
    canWrite: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
  rateLimitPerMin: number;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

let activeBearerToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setRestBearerToken(token: string | null): void {
  activeBearerToken = token;
}

export function setOnUnauthorized(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

async function requestJson<T>(path: string, init: RequestInit = {}, includeAuth = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof Uint8Array) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (includeAuth && activeBearerToken) {
    headers.set('Authorization', `Bearer ${activeBearerToken}`);
  }

  const res = await fetch(path, { ...init, headers });
  const body = await res.json().catch(() => null);

  if (!res.ok || !body || body.success !== true) {
    if (res.status === 401 && includeAuth && onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }
    throw new ApiError(
      res.status,
      body?.error ?? 'HTTP_ERROR',
      body?.message ?? `Request failed with status ${res.status}`,
    );
  }
  return body.data as T;
}

export async function fetchBinaryAuth(path: string): Promise<Uint8Array> {
  const headers = new Headers();
  if (activeBearerToken) {
    headers.set('Authorization', `Bearer ${activeBearerToken}`);
  }
  const res = await fetch(path, { headers });
  if (!res.ok) {
    if (res.status === 401 && onUnauthorizedCallback) onUnauthorizedCallback();
    throw new ApiError(res.status, 'BINARY_FETCH_FAILED', `Binary fetch failed (${res.status})`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

export interface SignupStatusResponse {
  initialized: boolean;
  signupsAllowed: boolean;
  registrationOpen: boolean;
  disableSignupsEnforced: boolean;
  reason: 'first_user_genesis' | 'invite_valid' | 'open' | 'env_disabled' | 'admin_disabled';
  inviteValid: boolean;
  inviteLabel?: string;
}

export const restApi = {
  getSignupStatus: (inviteToken?: string) =>
    requestJson<SignupStatusResponse>(
      inviteToken
        ? `/api/public/signup-status?invite=${encodeURIComponent(inviteToken)}`
        : '/api/public/signup-status',
      {},
      false,
    ),
  getAuthStatus: (inviteToken?: string) =>
    requestJson<SignupStatusResponse>(
      inviteToken
        ? `/api/auth/status?invite=${encodeURIComponent(inviteToken)}`
        : '/api/auth/status',
      {},
      false,
    ),
  registerOwner: (payload: {
    uuid: string;
    username: string;
    keyHash: string;
    displayName?: string;
    inviteToken?: string;
  }) =>
    requestJson<{ uuid: string; username: string; quotaBytes: number; createdAt: string }>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
      false,
    ),
  exchangeToken: (keyHash: string) =>
    requestJson<{
      token: string;
      expiresAt: string;
      actorType: 'human' | 'agent';
      user: { uuid: string; username: string; quotaBytes?: number };
      permissions: { canRead: boolean; canWrite: boolean; canEdit: boolean; canDelete: boolean };
    }>('/api/auth/token', { method: 'POST', body: JSON.stringify({ keyHash }) }, false),
  getMe: () =>
    requestJson<{
      uuid: string;
      username: string;
      displayName: string;
      avatarData: string;
      trashRetentionDays: 30 | 60 | 90;
      actorType: 'human' | 'agent';
      usedBytes: number;
      quotaBytes: number;
      createdAt?: string;
    }>('/api/auth/me'),
  updateProfile: (payload: { displayName?: string; avatarData?: string; trashRetentionDays?: 30 | 60 | 90 }) =>
    requestJson<{
      uuid: string;
      username: string;
      displayName: string;
      avatarData: string;
      trashRetentionDays: 30 | 60 | 90;
    }>('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
  logout: () => requestJson<{ loggedOut: boolean }>('/api/auth/logout', { method: 'POST' }),

  getTimelineHierarchy: () => requestJson<TimelineHierarchyResponse>('/api/timeline/hierarchy'),
  getMemories: () => requestJson<{ month: number; day: number; assets: AssetRecord[] }>('/api/timeline/memories'),
  getFacets: () =>
    requestJson<{
      mediaKinds: { image: number; video: number };
      cameras: Array<{ camera: string; count: number }>;
      tags: Array<{ tag: string; count: number }>;
    }>('/api/timeline/facets'),

  listAssets: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<{ assets: AssetRecord[] }>(`/api/assets${suffix}`);
  },
  patchAsset: (id: string, body: Record<string, unknown>) =>
    requestJson<{ asset: AssetRecord }>(`/api/assets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  batchAssets: (ids: string[], action: string, tag?: string) =>
    requestJson<{ updated: number }>('/api/assets/batch', {
      method: 'POST',
      body: JSON.stringify({ ids, action, tag }),
    }),
  deleteAsset: (id: string, permanent = false) =>
    requestJson<{ trashed?: boolean; permanentlyDeleted?: boolean }>(
      `/api/assets/${id}${permanent ? '?permanent=true' : ''}`,
      { method: 'DELETE' },
    ),
  emptyTrash: () => requestJson<{ purgedCount: number }>('/api/assets/trash/empty', { method: 'DELETE' }),

  checkDedup: (hmacs: string[]) =>
    requestJson<{ existing: Record<string, string> }>('/api/uploads/check-dedup', {
      method: 'POST',
      body: JSON.stringify({ hmacs }),
    }),
  initUpload: (payload: {
    assetId: string;
    origBlobId: string;
    thumbBlobId: string;
    expectedPlainSizeBytes: number;
    expectedChunks: number;
  }) =>
    requestJson<{ uploadId: string; assetId: string; maxChunkBytes: number }>('/api/uploads/init', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  putUploadThumb: (uploadId: string, bytes: Uint8Array) =>
    requestJson<{ thumbReceived: boolean }>(`/api/uploads/${uploadId}/thumb`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes as unknown as BodyInit,
    }),
  putUploadChunk: (uploadId: string, chunkIndex: number, bytes: Uint8Array) =>
    requestJson<{ chunkIndex: number }>(`/api/uploads/${uploadId}/chunk/${chunkIndex}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes as unknown as BodyInit,
    }),
  completeUpload: (uploadId: string, payload: Record<string, unknown>) =>
    requestJson<{ duplicate: boolean; asset?: AssetRecord }>(`/api/uploads/${uploadId}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listAlbums: () => requestJson<{ albums: AlbumRecord[] }>('/api/albums'),
  getAlbum: (id: string) => requestJson<{ album: AlbumRecord; assets: AssetRecord[] }>(`/api/albums/${id}`),
  createAlbum: (payload: { title: string; description?: string; assetIds?: string[] }) =>
    requestJson<{ album: AlbumRecord }>('/api/albums', { method: 'POST', body: JSON.stringify(payload) }),
  patchAlbum: (id: string, payload: Record<string, unknown>) =>
    requestJson<{ album: AlbumRecord }>(`/api/albums/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  addAssetsToAlbum: (id: string, assetIds: string[]) =>
    requestJson<{ added: number }>(`/api/albums/${id}/assets`, {
      method: 'POST',
      body: JSON.stringify({ assetIds }),
    }),
  removeAssetFromAlbum: (albumId: string, assetId: string) =>
    requestJson<{ removed: boolean }>(`/api/albums/${albumId}/assets/${assetId}`, { method: 'DELETE' }),
  deleteAlbum: (id: string) => requestJson<{ deleted: boolean }>(`/api/albums/${id}`, { method: 'DELETE' }),

  reserveShareToken: () => requestJson<{ shareId: string; token: string }>('/api/shares/reserve-token', { method: 'POST' }),
  listShares: () => requestJson<{ shares: ShareRecord[] }>('/api/shares'),
  createShare: (payload: Record<string, unknown>) =>
    requestJson<{ id: string; token: string; expiresAt: string | null }>('/api/shares', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeShare: (id: string) => requestJson<{ revoked: boolean }>(`/api/shares/${id}`, { method: 'DELETE' }),

  getPublicShare: (token: string) =>
    requestJson<{
      share: {
        id: string;
        token: string;
        kind: 'asset' | 'album';
        titlePublic: string;
        includeExif: boolean;
        expiresAt: string | null;
      };
      items: Array<{
        assetId: string;
        mediaKind: 'image' | 'video';
        width: number;
        height: number;
        durationMs: number;
        sizeBytes: number;
        capturedAtMs: number;
        mimeType: string;
        origBlobId: string;
        thumbBlobId: string;
        shareWrappedFek: string;
        shareSanitizedMeta: string;
      }>;
    }>(`/api/public/shares/${token}`, {}, false),

  listAgentKeys: () => requestJson<LobsterKeyRecord[]>('/api/agent-keys'),
  mintAgentKey: (payload: {
    name: string;
    permissions: { canRead: boolean; canWrite: boolean; canEdit: boolean; canDelete: boolean };
    rateLimitPerMin?: number;
    expiresInDays?: number | null;
  }) =>
    requestJson<LobsterKeyRecord & { plaintextKey: string }>('/api/agent-keys', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeAgentKey: (id: string) => requestJson<{ id: string; revokedAt: string }>(`/api/agent-keys/${id}/revoke`, { method: 'PATCH' }),
  deleteAgentKey: (id: string) => requestJson<{ deleted: boolean }>(`/api/agent-keys/${id}`, { method: 'DELETE' }),
};
