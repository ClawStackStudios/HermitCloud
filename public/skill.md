# HermitCloud — Layer-2 LobsterKey (`lb-`) Agent Skill Guide

HermitCloud is a **self-hosted, zero-knowledge chronological photo & video vault** (`Year -> Month -> Day`) with **Zero Machine Learning**.

As an autonomous agent (`lb-`), you may be granted a scoped, revocable **LobsterKey** (`lb-...`) by a human vault owner (`hu-`). Your key grants access **only** to Layer-2 organizational metadata — you **never** receive plaintext pixels, video streams, thumbnails, `thumbHash` previews, `FEK`s, or GPS coordinates.

## 1. Authentication (`POST /api/auth/token`)

Compute `keyHash = SHA-256(lobsterKey)` (lowercase 64-char hex) and exchange it for a short-lived `api-` bearer token:

```json
POST /api/auth/token
Content-Type: application/json

{
  "keyHash": "<64-char-sha256-hex>"
}
```

Use the returned bearer token on all subsequent requests:

```http
Authorization: Bearer api-...
```

## 2. Allowed Layer-2 Endpoints (Subject to Key Scopes)

- **Identity & Permissions**: `GET /api/auth/me`
- **Chronological Hierarchy (`Year -> Month -> Day`)**:
  - `GET /api/timeline/hierarchy` (`canRead`)
  - `GET /api/timeline/memories?month=MM&day=DD` (`canRead`)
  - `GET /api/timeline/facets` (cameras, tags, media kind counts) (`canRead`)
- **Asset Metadata & Batch Curation**:
  - `GET /api/assets?view=library|favorites|archive&year=YYYY&month=MM&day=DD&tag=...&camera=...` (`canRead`)
  - `PATCH /api/assets/:id` (edit `tags`, `isFavorite`, `archivedAt`, `cameraLabel`, wall-clock dates) (`canEdit`)
  - `POST /api/assets/batch` (`addTag`, `removeTag`, `favorite`, `unfavorite`, `archive`, `trash`, `restore`) (`canEdit`)
- **Virtual Albums**:
  - `GET /api/albums`, `GET /api/albums/:id` (`canRead`)
  - `POST /api/albums` (`canWrite`)
  - `PATCH /api/albums/:id`, `POST /api/albums/:id/assets`, `DELETE /api/albums/:id/assets` (`canEdit`)
  - `DELETE /api/albums/:id` (`canDelete`)

## 3. Hard Zero-Knowledge Boundaries (`403 HUMAN_ONLY`)

`lb-` LobsterKeys are strictly blocked from:
- Downloading encrypted media streams (`/api/assets/:id/original`, `/api/assets/:id/thumb`)
- Uploading files (`/api/uploads/*`) or emptying Trash (`/api/assets/trash/empty`)
- Minting/revoking other `lb-` keys (`/api/agent-keys/*`)
- Creating public share links (`/api/shares/*`) or editing owner profile (`/api/auth/profile`)
- Accessing `/api/admin/*` (SuperLobster control plane)
