# 🗺️ ROADMAP.md — HermitCloud Trajectory

> **Permanent Principle**: HermitCloud contains **ZERO Machine Learning** now and forever. Chronological `Year → Month → Day` structure, authentic EXIF metadata, and optional scoped `lb-` **LobsterKeys** replace opaque ML pipelines.

---

## ✅ v0.1.0 — Sovereign Chronological Photos MVP (Shipped Baseline)

- [x] **ClawKeys©™ & Registration Gate**: Public `/` landing page, 3-step download-before-register `/setup` (`hermitcloud_identity_<username>.json`), automatic first-owner registration lock (`ALLOW_OPEN_SIGNUPS=false` default), two-mode `/login` (JSON drop + raw `hu-` paste), and `Retract` inactivity auto-lock.
- [x] **Envelope-Wrapped Chunked ShellCryption (`HC-STREAM-v1`)**: Random 256-bit `FEK` per asset, 3 HKDF subkeys (`orig`, `thumb`, `meta`), 4 MB `AES-GCM-256` chunks with reorder/truncation AAD protection, and pure-TS HTTP LAN fallback (`webCryptoFallback.ts`).
- [x] **Zero-Knowledge Deduplication & Takeout Ingestion**: Keyed 4 MB streaming `HMAC-SHA256` duplicate skip, pure-TS JPEG/TIFF EXIF parser preserving camera wall-clock `Year/Month/Day`, Google Takeout `.json` sidecar pairing, and client-side `360px` WebP + Layer-1 `thumbHash` generation.
- [x] **Google Photos / Immich Timeline UX**: `Days · Months · Years` zoom granularity, justified aspect-ratio rows, right-edge `Year · Month` time scrubber, `"On This Day"` calendar memories strip, full-screen `<dialog>` Lightbox + EXIF/Tag inspector, Favorites, Archive, and crash-safe Trash.
- [x] **Scoped Layer-2 LobsterKeys (`lb-`)**: Hash-only agent credentials with per-key rate limits (`canRead`, `canWrite`, `canEdit`, `canDelete`) enabling autonomous album and `#tag` curation while withholding pixels, `FEK`s, GPS, and permanent purge.
- [x] **Zero-Knowledge `#Fragment` Sharing**: Single-asset and full-album share links (`/s/:token#<ShareSecret>`) with default GPS stripping and instant revocation.
- [x] **Single-Container Docker Deployment**: Multi-stage Node 20 Alpine `Dockerfile`, independent `PUID`/`PGID` entrypoint remapping, segregated `db.sqlite` + `audit.sqlite`, and sharded `data/blobs/`.

---

## 🧭 v0.2.0 — Streaming Scale & Sovereign Mobility (Planned)

- [ ] **Service Worker HTTP Range Video Decryptor**: Intercept `<video>` range requests in a client Service Worker to translate byte offsets into on-the-fly 4 MB `HC01` chunk fetches + decryption for multi-gigabyte 4K movies without buffering full blobs.
- [ ] **Streamed Encrypted Archive Export & Restore**: One-click zero-knowledge full-library backup archive (`client-zip` Web Streams) pairing `db.sqlite` metadata envelopes with encrypted media streams.
- [ ] **One-Way Public-Key Agent Dropboxes (`X25519`)**: Allow write-only `lb-` CLI scripts and headless phone backup shortcuts to seal incoming photos *to* the owner's public key without holding the master `hu-` key.
- [ ] **Offline Coordinate Grid / Self-Hosted Tile Map**: Optional zero-telemetry map view over decrypted Layer-1 EXIF GPS coordinates (strictly opt-in, zero third-party map API tracking).

---

## 🧭 v0.3.0 — Native Companion & Reef Handshake (Future)

- [ ] **Reef Handshake QR Pairing (`hermitcloud://pair`)**: Instant mobile companion pairing backed by host EC P-256 `instance.key` TLS rotation manifests.
- [ ] **Android Background Camera Roll Vaulting**: Automatic Wi-Fi / Tailscale camera-roll delta backup encrypting directly on device before upload.
