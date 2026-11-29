# 🏗️ ARCHITECTURE.md — HermitCloud Construction Blueprints

> Single-container, zero-knowledge chronological photo storage (`Year → Month → Day`) with zero machine learning.

---

## 1. ASCII System Construction Blueprint

```text
+======================================================================================+
|                           BROWSER CLIENT (React 19 + Vite 6)                         |
|--------------------------------------------------------------------------------------|
|  [Public Routes]             [Authenticated Shell (/photos, /explore, /albums, ...)] |
|   /          LandingPage      +-- PhotosTimelinePage (Years | Months | Days + Scrub) |
|   /setup     SetupScreen      +-- LightboxModal (Native <dialog>, HC01 Stream, EXIF) |
|   /login     LoginScreen      +-- ExplorePage (Cameras, Media Types, #Tags, Zero-ML) |
|   /s/:token  PublicSharePage  +-- AlbumsPages / SharesManagePage / SettingsPage      |
|                                                                                      |
|  [Client Media & Crypto Pipeline — Zero Server Trust]                                |
|   FileList -> takeoutSidecar.ts -> exifParser.ts -> browserThumbnailer.ts (360p WebP)|
|            -> assetCrypto.ts (Keyed Dedup HMAC + 32B FEK + 4MB HC01 AES-GCM Chunks)  |
|            -> ThumbnailUrlCache (Bounded 400-entry Blob LRU, purged on Retract lock) |
+==========================================|===========================================+
                                           |
                       HTTPS / LAN HTTP    |  Bearer api-* + Opaque Ciphertext Only
                     (webCryptoFallback.ts)|  (Plaintext hu-, FEK, GPS NEVER sent)
                                           v
+======================================================================================+
|                     CARAPACE GATEWAY (Node 20 + Express 5 — Port 6767)               |
|--------------------------------------------------------------------------------------|
|  Helmet + CORS + Rate Limiters + Zod Schemas + Pre-Stream HTTP 413 Quota Guards      |
|                                                                                      |
|  +-- /api/public         Signup gate evaluator & /api/public/shares/:token viewer |
|  +-- /api/auth           Genesis #1 + DISABLE_SIGNUPS / invites, timingSafeEqual     |
|  +-- /api/admin          SuperLobster Vaultwarden plane (ADMIN_TOKEN + HttpOnly 20m) |
|  +-- /api/agent-keys     Human-only mint/revoke of scoped lb- LobsterKeys            |
|  +-- /api/timeline       <1ms Year->Month->Day buckets, On-This-Day, Layer-2 Facets  |
|  +-- /api/uploads        HMAC dedup check, staging .part writes, fsync + rename      |
|  +-- /api/assets         Paginated queries, batch tag/fav/archive, HTTP 206 Range    |
|  +-- /api/albums         Virtual many-to-many collections (Human & lb- Agent shared) |
|  +-- /api/shares         Owner share management + #fragment secret links             |
+====================|=============================================|===================+
                     |                                             |
          MetadataGuard (HC-META)                       UUIDv4 Sharded Streams
     (Double-Encryption Firewall Active)             (Atomic staging -> rename)
                     v                                             v
+-----------------------------------------+   +----------------------------------------+
|  DATA_DIR/db.sqlite (WAL + Foreign Keys)|   |  DATA_DIR/blobs/                       |
|   - users, api_tokens, lobster_keys     |   |   +-- staging/<upload_uuid>/           |
|   - assets (Y/M/D indexed + wrapped_fek)|   |   +-- thumbs/<aa>/<bb>/<uuid>.enc      |
|   - albums, album_assets                |   |   +-- originals/<aa>/<bb>/<uuid>.enc   |
|   - share_links, share_items            |   +----------------------------------------+
|   - system_settings, invite_tokens      |   |  DATA_DIR/backups/                     |
|   - uptime_buckets                      |   |   +-- hermitcloud-*.sqlite + manifests |
|                                         |   +----------------------------------------+
|  DATA_DIR/audit.sqlite (Segregated)     |
|   - audit_events (Append-only redacted) |
+-----------------------------------------+
```

---

## 2. Ingestion & Crash-Safety Sequence

```mermaid
sequenceDiagram
    autonumber
    participant U as Browser Client
    participant API as Express 5 Gateway
    participant FS as Sharded BlobStore
    participant DB as SQLite (db.sqlite)

    U->>U: Pair Takeout JSON + Compute 4MB Chained Dedup HMAC
    U->>API: POST /api/uploads/check-dedup { hmacs }
    API->>DB: SELECT id FROM assets WHERE owner_uuid=? AND dedup_hmac IN (...)
    API-->>U: { existing: {} }
    U->>U: Parse EXIF (Wall-Clock Y/M/D) + Render 360p WebP + ThumbHash
    U->>U: Generate 32B FEK -> Wrap FEK & Seal privateExif + HC01 Chunks
    U->>API: POST /api/uploads/init (Pre-Stream 413 Quota Check)
    API->>FS: Create blobs/staging/<uploadId>/
    API-->>U: 201 { uploadId }
    U->>API: PUT /api/uploads/:uploadId/thumb (Encrypted WebP)
    U->>API: PUT /api/uploads/:uploadId/chunk/0..N (4MB HC01 Chunks)
    U->>API: POST /api/uploads/:uploadId/complete (Wrapped FEK + Metadata)
    API->>FS: fsync(thumb.part, orig.part) -> Atomic rename to aa/bb/*.enc
    API->>DB: MetadataGuard.prepareWrite -> INSERT INTO assets
    API-->>U: 201 { asset }
```

---

## 3. Repository Module Map & Line-Count Discipline

Every file is scoped to a single feature or boundary (target `~150–300` lines, hard ceiling `500` lines):

```text
HermitCloud/
├── migrations/
│   ├── 0001_initial_photos.{up,down}.sql # Chronological Y/M/D schema & indexes
│   └── 0002_user_profile.{up,down}.sql   # Owner display_name & avatar_data columns
├── src/
│   ├── context/
│   │   ├── AuthContext.tsx              # Zero-knowledge session, profile, Retract lock
│   │   ├── ThemeContext.tsx             # Light/Dark/Auto 500ms circular View Transition reveal
│   │   └── SettingsContext.tsx          # Dual-mode Settings tab + timeline display prefs
│   ├── lib/
│   │   ├── crypto/
│   │   │   ├── webCryptoFallback.ts     # Pure-TS SHA-256, HMAC, HKDF, AES-GCM-256
│   │   │   ├── keyGen.ts                # Unbiased Base62 hu- / lb- / api- generators
│   │   │   ├── shellCryption.ts         # Fail-closed Layer-1 HKDF & JSON v1 envelopes
│   │   │   └── assetCrypto.ts           # Per-asset FEK, 3 subkeys, HC01 stream, dedup HMAC
│   │   ├── media/
│   │   │   ├── exifParser.ts            # Pure-TS JPEG/TIFF EXIF & wall-clock date parser
│   │   │   ├── takeoutSidecar.ts        # Google Takeout .json sidecar pairing
│   │   │   ├── thumbHash.ts             # 3x3 blurred SVG placeholder codec
│   │   │   └── browserThumbnailer.ts    # Canvas 360p WebP + video poster extractor
│   │   ├── cache/
│   │   │   └── thumbnailUrlCache.ts     # 400-entry Blob URL LRU + Retract zeroizer
│   │   └── identityFile.ts              # Strict ClawKey JSON validator & downloader
│   ├── services/api/
│   │   ├── restAdapter.ts               # Centralized envelope client
│   │   └── photoIngestionService.ts     # Bounded multi-worker encrypted uploader
│   ├── features/
│   │   ├── landing/LandingPage.tsx      # Public front door + gate badge + ThemeToggle
│   │   ├── auth/{SetupScreen,LoginScreen}.tsx
│   │   ├── shell/{PhotosShell,SidebarNav,IngestionDock}.tsx
│   │   ├── timeline/{PhotosTimelinePage,TimelineControls,TimeScrubber}.tsx
│   │   ├── lightbox/{LightboxModal,ExifInfoDrawer}.tsx
│   │   ├── explore/ExplorePage.tsx      # Deterministic Camera / Media / Tag explorer
│   │   ├── albums/AlbumsPages.tsx       # Virtual albums + Agent attribution
│   │   ├── share/{ShareModal,SharesManagePage,PublicSharePage}.tsx
│   │   └── settings/
│   │       ├── SettingsPage.tsx         # 3-tab ClawStack Settings shell
│   │       └── components/{ProfileTab,AppearanceTab,LobsterKeysTab,LobsterKeyCard,LobsterKeyWizard}.tsx
│   └── server/
│       ├── app.ts / index.ts            # Express 5 gateway & graceful shutdown
│       ├── config/storageConfig.ts      # Clamped env bounds & 32B key entropy check
│       ├── database/connection.ts       # db.sqlite + segregated audit.sqlite
│       ├── middleware/auth.ts           # Bearer api-*, requireHuman, LobsterKey limiter
│       ├── storage/blobStore.ts         # Sharded staging -> fsync -> atomic commit
│       ├── utils/{fieldEncryption,metadataGuard,httpEnvelope}.ts
│       └── routes/{auth,agentKeys,timeline,uploads,assets,assetBatchAndStream,albums,shares}.ts
└── tests/
    ├── crypto-and-identity.test.ts      # Crypto parity, chunk tamper, HMAC dedup
    ├── media-and-cache.test.ts          # EXIF, Takeout JSON, ThumbHash, LRU eviction
    ├── api-vertical-slice.test.ts       # End-to-end live HTTP + SQLite + BlobStore oracle
    └── profile-api.test.ts              # Profile MetadataGuard, SVG XSS guard, lb- 403
```
