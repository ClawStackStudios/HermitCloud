# 🦀 src/CRUSTAGENT.md — Code-Level Seams, Patterns & Anti-Patterns

When I work inside `src/`, every directory owns one responsibility and stays well below the 500-line ceiling (targeting ~150–280 lines). Here is the map of load-bearing code seams and the traps I refuse to step into.

## 1. Load-Bearing Code Seams

- **`src/lib/crypto/webCryptoFallback.ts` ↔ `shellCryption.ts` ↔ `assetCrypto.ts`**
  - *Why this seam exists*: Self-hosters frequently open `http://192.168.x.x:6767` on Unraid LAN where browsers disable `window.crypto.subtle`. `shellCryption.ts` transparently routes HKDF and AES-GCM-256 to `webCryptoFallback.ts` when `crypto.subtle` is absent, emitting byte-identical envelopes.
  - *Per-Asset Key Hierarchy*: `assetCrypto.ts` generates one random 32-byte `FEK` per uploaded photo/video and derives three isolated subkeys via HKDF (`orig`, `thumb`, `meta`). Re-sharing a photo or 200-photo album via `/s/:token#<ShareSecret>` re-wraps only the 32-byte `FEK`s — zero blob duplication on disk.
  - *Chunk Tamper Defense*: `HC01` streams bind each 4 MB chunk's GCM authentication tag to `${blobId}:${chunkIndex}:${isFinal ? 1 : 0}`. Reordering chunks or truncating the final chunk fails closed immediately.

- **`src/lib/media/exifParser.ts` + `takeoutSidecar.ts`**
  - *Wall-Clock Date Preservation*: Evening photos (`2026:07:04 21:30:00`) must stay on July 4th even when the server runs in UTC. `exifParser.ts` extracts camera wall-clock `capturedYear`, `capturedMonth`, and `capturedDay` directly before encryption, and `takeoutSidecar.ts` pairs Google Takeout `.supplemental-metadata.json` files automatically on drag-and-drop.

- **`src/lib/cache/thumbnailUrlCache.ts` ↔ `AuthContext.tsx`**
  - *Memory Leak Defense*: Decrypted thumbnails become `blob:` ObjectURLs in the browser, which the browser never garbage-collects automatically. `ThumbnailUrlCache` caps active URLs at 400 entries, calls `URL.revokeObjectURL()` on LRU eviction, deduplicates concurrent in-flight fetches, and purges 100% of URLs when `retractVault()` locks the session.

- **`src/server/utils/metadataGuard.ts` (The Double-Encryption Firewall)**
  - Only `users.{display_name, avatar_data}`, `assets.{file_name, mime_type, camera_label, tags}`, `albums.{title, description}`, and `share_links.{title_public}` enter Layer-2 `HC-META` server encryption. `wrapped_fek` and `private_exif` are checked against `FIREWALL_FORBIDDEN_COLUMNS` so Layer-1 envelopes are never double-encrypted.

- **`src/context/ThemeContext.tsx` ↔ `src/index.css` ↔ `index.html`**
  - *Tailwind v4 Polarity Seam*: `@variant dark (&:where(.dark, .dark *));` in `src/index.css` unlocks class-based Light/Dark toggling in Tailwind v4, while the inline anti-FOUT boot script in `index.html` applies `.light`/`.dark` and `<meta name="color-scheme">` before React mounts. `ThemeContext` drives the 500ms circular `clipPath` View Transition reveal on `::view-transition-new(root)` and gracefully skips animation under `prefers-reduced-motion: reduce`.

- **`src/server/middleware/requireAdmin.ts` ↔ `src/server/routes/admin*.ts` ↔ `src/features/admin/`**
  - *Vaultwarden Isolation Seam*: SuperLobster (`/superlobster`) has zero user-UI links, authenticates solely against `.env` `ADMIN_TOKEN` via `HttpOnly; SameSite=Strict; Path=/api/admin` cookies (`hc_admin_session`), fails closed (`503 ADMIN_DISABLED`) when unset/weak, and queries only structural non-PII user metrics while leaving `Bearer` routes unreachable without a user token.

## 2. Anti-Patterns to Refuse

- **Never store `thumbHash` or GPS outside `private_exif`**: A `thumbHash` reconstructs a blurry image of the photo. Storing it in plaintext SQLite leaks visual previews on a compromised host.
- **Never send raw `SHA-256(file)` for deduplication**: Always use `computeDedupHmacFromChunks(dedupKey, chunks)` keyed by `hu-` so the server cannot run known-image dictionary lookups.
- **Never register Express 5 `/:id` routes above static routes**: Static endpoints (`/batch`, `/trash/empty`, `/check-dedup`, `/reserve-token`) must precede dynamic parameter routes.
- **Never unlink blobs before deleting the SQLite row**: On permanent Trash purge (`routes/assets.ts`), delete the `assets` row in SQLite *first*, then unlink `.enc` files so a mid-purge crash never leaves broken UI tiles.
