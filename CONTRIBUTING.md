# 🤝 CONTRIBUTING.md — Engineering Standards & Verification Guide

HermitCloud follows **ClawStack Studios©™** engineering discipline: **KISS, YAGNI, OWASP, and Build for the Delete Key**.

---

## 1. Non-Negotiable Code Boundaries

1. **File Granularity Ceiling (`~250` Target / `500` Max)**:
   - Every file owns a single component, route slice, or cryptographic primitive.
   - If a file approaches `300–350` lines, split it along its natural domain seam before adding features. **500 lines is a hard review rejection.**
2. **Zero Machine Learning**:
   - Do not introduce facial recognition, embedding models, vector databases, or background ML workers. Organization belongs to deterministic calendar/EXIF indexes and optional `lb-` **LobsterKeys**.
3. **Zero Native Browser Dialogs**:
   - Never call `alert()`, `confirm()`, or `prompt()`. Always use `ModalDialog` / `ConfirmDialog` (`src/components/ui/ModalDialog.tsx`) built on native `<dialog>.showModal()`.
4. **Two-Layer Git Commit Attribution**:
   Every commit must follow Conventional Commits with explicit human + AI trailers:
   ```text
   feat(timeline): add Year/Month/Day granularity zoom switcher

   User: Lucas <directive / architectural intent>
   AI: Antigravity <summary of seams touched and verification evidence>
   ```

---

## 2. Understanding Our Test Suite (`npm test`)

We run tests directly on Node's built-in test runner via `tsx --test tests/*.test.ts` — fast (~2–8 seconds), zero brittle DOM-mocking bloat, and 100% deterministic. Here is what each suite teaches and verifies:

### A. `tests/crypto-and-identity.test.ts` — *Cryptographic Contract & Tamper Oracles*
- **Cross-Engine Parity**: Encrypts data with native WebCrypto (`crypto.subtle`) and decrypts it using our pure-TypeScript fallback (`webCryptoFallback.ts`), and vice-versa. This proves self-hosters on plain-HTTP Unraid LAN (`http://192.168.x.x:6767`) produce the exact same bytes as HTTPS browsers.
- **Chunk Truncation & AAD Binding**: Splits a payload across multiple `HC01` chunks, then deliberately chops off the last chunk and swaps `blobId`s to verify `decryptWholeStream` throws `ShellCryptionError` (fail-closed) rather than returning partial/corrupted bytes.
- **Keyed Deduplication Privacy**: Confirms identical files produce identical `HMAC-SHA256` digests for the same owner regardless of chunk size, while producing completely different digests from raw `SHA-256` or another user's key.

### B. `tests/media-and-cache.test.ts` — *Binary EXIF, Takeout Migration & Memory Safety*
- **Wall-Clock EXIF Preservation**: Synthesizes a binary little-endian TIFF/EXIF header taken at `23:45:10` on October 31st and verifies `parseExifFromBytes` keeps `capturedDay = 31` instead of drifting to November 1st in UTC.
- **Google Takeout Sidecar Pairing**: Verifies `.supplemental-metadata.json` files attach to their matching `.JPG` and ignore `0.0, 0.0` null-island coordinates.
- **Bounded `Blob` URL LRU Eviction**: Feeds 10 thumbnails into an 8-slot `ThumbnailUrlCache` with an injected spy revoker, proving entries `1` and `2` are deterministically revoked on eviction and all remaining entries are revoked on `clearAll()` (preventing browser RAM leaks).

### C. `tests/api-vertical-slice.test.ts` — *Full Live HTTP + SQLite + Sharded Disk Slice*
- Boots the real Express 5 `createApp` on an ephemeral localhost port backed by temporary `db.sqlite`, `audit.sqlite`, `DB_ENCRYPTION_KEY` (`MetadataGuard`), and `ShardedBlobStore`.
- Walks the complete lifecycle end-to-end:
  1. First `hu-` owner registration succeeds (`201`); second signup fails at the **Registration Gate** (`403`).
  2. Multi-chunk `HC01` upload commits to disk; raw SQLite inspection proves `file_name` and `tags` are `HC-META` encrypted while `wrapped_fek` and `private_exif` remain untouched by Layer 2 (**Double-Encryption Firewall**).
  3. Scoped `lb-` **LobsterKey** mints, authenticates, curates an Album (`createdByActor: "agent:..."`), gets blocked (`403`) from reading raw media blobs or minting keys, and loses access (`401`) the instant it is revoked.
  4. Public `/api/public/shares/:token` verifies `Referrer-Policy: no-referrer`, strips GPS when `includeExif=false`, and unlinks `.enc` files from disk on `DELETE /api/assets/trash/empty`.

---

## 3. Pre-Commit Quality Gates

Run all three commands and require `0` errors before committing:

```bash
npm run lint     # Strict TypeScript check (tsc --noEmit)
npm test         # All unit + vertical-slice integration tests
npm run build    # Production Vite SPA + esbuild server bundle
```
