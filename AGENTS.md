# AGENTS.md — HermitCloud Project Rules & Invariants

## 1. Meaning & Purpose

- **Mission**: Self-hosted, zero-knowledge chronological photo and video vault (`Year → Month → Day`) built for the **ClawStack Studios©™** ecosystem.
- **Zero Machine Learning by Principle**: Zero facial recognition, zero CLIP embeddings, zero Python ML daemons, zero GPU idle burn. Organization is deterministic (`Year / Month / Day`, EXIF cameras, `#tags`, virtual albums) and optionally curated by scoped `lb-` **LobsterKeys©™** — if a user never mints an `lb-` key, zero agents ever touch the vault.
- **Zero-Knowledge Pixel & GPS Opacity**: Every asset receives a random 256-bit File Encryption Key (`FEK`) wrapped under the owner's `hu-` **ClawKey©™** (`ShellCryption©™`), with thumbnails, originals, `thumbHash` previews, and GPS coordinates encrypted client-side (`HC-STREAM-v1`) before touching the wire.

---

## 2. Top-Level Invariables

1. **Zero-Knowledge by Construction**: Server and `lb-` agents must NEVER receive, log, or store plaintext `hu-` keys, unwrapped `FEK`s, plaintext thumbnails/originals, `thumbHash` previews, GPS coordinates, or URL `#fragment` share secrets.
2. **Registration Gate & SuperLobster Control Plane**: Genesis User #1 always hatches freely. Additional registrations obey `DISABLE_SIGNUPS` (`.env`), SuperLobster `system_settings.allow_signups`, and single-use `inv_` invites. All `hu-` humans are equal isolated peers (zero admin users in `users`); `/superlobster` is Vaultwarden-gated by `.env` `ADMIN_TOKEN` (`HTTP 503` when unset/weak).
3. **Mandatory Ownership Scoping**: Every SQL query scopes strictly by `WHERE owner_uuid = ?`. Cross-tenant probes return `404 Not Found` (never `403`).
4. **Double-Encryption Firewall**: Layer-1 client-encrypted columns (`wrapped_fek`, `private_exif`, `share_wrapped_fek`, `share_sanitized_meta`) are categorically excluded from `src/server/utils/metadataGuard.ts`.
5. **Quarantine Before Destruction**: Deleting moves assets to `Trash` (`trashed_at`). Permanent disk purge requires `requireHuman` (or SuperLobster cascade delete) and deletes the SQLite row *before* unlinking sharded `.enc` blobs so crashes never produce broken UI references.
6. **File Granularity Ceiling**: Target `~150–300` lines per file; **500 lines is the hard ceiling**. Always slice by feature (`src/features/*`, `src/server/routes/*`, `src/lib/*`).
7. **Documentation Bows to Code**: Every route, script, port, and env var documented in `README.md`, `ARCHITECTURE.md`, and `SECURITY.md` must match shipped runtime code.

---

## 3. Navigation & Seams

- **Crypto Core (`src/lib/crypto/`)**: `webCryptoFallback.ts` (HTTP LAN fallback), `keyGen.ts` (`hu-`, `lb-`, `api-`), `shellCryption.ts` (HKDF + JSON v1 envelope), `assetCrypto.ts` (`FEK` 3-subkey derivation, `HC01` 4 MB chunked stream, keyed `HMAC-SHA256` dedup).
- **Client Media & Cache (`src/lib/media/`, `src/lib/cache/`)**: `exifParser.ts`, `takeoutSidecar.ts`, `thumbHash.ts`, `browserThumbnailer.ts`, `thumbnailUrlCache.ts` (bounded 400-entry `Blob` URL LRU purged on `Retract`).
- **Carapace API (`src/server/`)**: Express 5 gateway (`app.ts`, `index.ts`, `config/envValidator.ts`), `middleware/requireAdmin.ts` (`hc_admin_session` volatile cookie), `storage/blobStore.ts` (sharded `data/blobs/{thumbs,originals}/aa/bb/*.enc`), `database/connection.ts` (`db.sqlite` + segregated `audit.sqlite`), `utils/metadataGuard.ts` (`HC-META` Layer-2 cipher), `utils/backupManager.ts`.
- **Reef Modernist UI (`src/features/`)**: `landing/`, `auth/`, `shell/`, `timeline/`, `lightbox/`, `explore/`, `albums/`, `share/`, `settings/`, `admin/` (URL-only `/superlobster`).
- **Verification Oracles (`tests/`)**: `crypto-and-identity.test.ts`, `media-and-cache.test.ts`, `api-vertical-slice.test.ts`, `profile-api.test.ts`, `superlobster-admin.test.ts` executed via `npm test` (`tsx --test`) and `npm run lint` (`tsc --noEmit`).
