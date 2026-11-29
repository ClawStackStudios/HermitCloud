# 🔐 SECURITY.md — ClawKeys©™, ShellCryption©™ & Threat Model

HermitCloud is engineered around a single existence constraint: **build features around security, never security around features**. A stolen hard drive, SQLite database dump, or compromised container process must yield zero readable photographs, zero thumbnails, and zero GPS coordinates.

---

## 1. ClawKeys©™ Key Hierarchy

| Prefix | Credential | Length | Storage & Transmission Contract |
| :--- | :--- | :--- | :--- |
| `hu-` | **Human ClawKey** | 67 chars (`hu-` + 64 Base62) | Generated in browser via rejection-sampled CSPRNG. **Plaintext never crosses the wire.** Server stores only `SHA-256(hu-)` validated via `crypto.timingSafeEqual()`. Doubles as the client-side HKDF seed. |
| `lb-` | **Agent LobsterKey** | 67 chars (`lb-` + 64 Base62) | Minted by human owners (`requireHuman`), returned **once** at creation, stored hash-only (`key_hash` + prefix fingerprint). Scoped via `canRead`, `canWrite`, `canEdit`, `canDelete` + per-key sliding-window rate limit. |
| `api-` | **Session Bearer** | 36 chars (`api-` + 32 Base62) | Issued by `POST /api/auth/token`, stored hashed (`SHA-256(api-)`) in `api_tokens` with TTL expiry, and deleted immediately on logout or `lb-` key revocation. |
| `#secret` | **Fragment Share Secret** | 44 Base62 chars | Carried exclusively after `#` in `/s/:token#<secret>`. Browsers never transmit URL fragments over HTTP, and public share endpoints enforce `Referrer-Policy: no-referrer`. |

---

## 2. Dual-Layer + Stream Cryptographic Model

```mermaid
flowchart TB
    classDef l1 fill:#4c0519,stroke:#fb7185,stroke-width:2px,color:#fff1f2;
    classDef l2 fill:#1e293b,stroke:#38bdf8,stroke-width:2px,color:#f0f9ff;
    classDef disk fill:#064e3b,stroke:#34d399,stroke-width:2px,color:#ecfdf5;

    subgraph Layer1 ["Layer 1: Client-Side Zero-Knowledge (Browser Only)"]
        SK["ShellKey = HKDF-SHA256(hu-, userUuid, 'hermitcloud-shellcryption-v1')"]:::l1
        FEK["Random 32-Byte Per-Asset FEK\nWrapped by ShellKey (AAD = assets_fek:<id>)"]:::l1
        SUB["3 HKDF Subkeys from FEK:\n1. hc-asset-orig-v1 (4MB HC01 Stream)\n2. hc-asset-thumb-v1 (360px WebP HC01)\n3. hc-asset-meta-v1 (ThumbHash + GPS + EXIF)"]:::l1
        DEDUP["Keyed Dedup = Chained HMAC-SHA256(dedupKey, 4MB slices)"]:::l1
    end

    subgraph Layer2 ["Layer 2: Server MetadataGuard (Optional DB_ENCRYPTION_KEY)"]
        MG["HC-META AES-256-GCM\nEncrypts file_name, mime_type, camera_label, tags, album title"]:::l2
    end

    subgraph Storage ["Bind-Mounted Persistence (DATA_DIR)"]
        DB[("db.sqlite + audit.sqlite")]:::disk
        FS[("blobs/{thumbs,originals}/aa/bb/<uuid>.enc")]:::disk
    end

    SK --> FEK --> SUB
    SUB -->|"Opaque Ciphertext"| FS
    FEK -->|"Opaque Envelope (Firewall Protected)"| DB
    DEDUP --> DB
    MG --> DB
```

### `HC-STREAM-v1` (`HC01`) Binary Framing
Every encrypted thumbnail and original media stream uses a self-describing 20-byte header followed by authenticated chunks:
- `Bytes 0..3`: Magic ASCII `HC01`
- `Bytes 4..7`: Big-endian `uint32` `plainChunkSize` (`4,194,304` bytes default)
- `Bytes 8..19`: 96-bit random `baseNonce`
- Per chunk `i`: `IV = baseNonce XOR uint32BE(i)` and `AAD = "${blobId}:${i}:${isFinal ? 1 : 0}"`.
  - **Reorder protection**: Swapping chunk `0` and chunk `1` breaks `AAD` and `IV`, failing GCM authentication immediately.
  - **Truncation protection**: Dropping trailing chunks causes the premature last chunk (`isFinal = 0`) to be verified against `isFinal = 1`, failing closed immediately.

---

## 3. Actor Visibility Matrix

| Actor | Layer-2 Metadata (`fileName`, `camera`, `tags`, `Y/M/D`) | `thumbHash` & GPS (`privateExif`) | Thumbnails & Original Media | Permanent Trash Purge |
| :--- | :---: | :---: | :---: | :---: |
| **Human Owner (`hu-`)** | ✅ Yes | ✅ Yes (Client decrypts) | ✅ Yes (Client decrypts) | ✅ Yes |
| **Scoped Agent (`lb-`)** | ✅ Yes (Per permission flags) | ❌ Withheld (`null` + encrypted) | ❌ Blocked (`403 HUMAN_ONLY`) | ❌ Blocked (`403 HUMAN_ONLY`) |
| **Public Share Visitor** | Scoped title + dimensions | GPS stripped by default | ✅ Shared items only (via `#fragment`) | ❌ No |
| **Compromised Server / Disk** | Encrypted if `DB_ENCRYPTION_KEY` set | ❌ Opaque AES-GCM-256 | ❌ Opaque `HC01` AES-GCM-256 | N/A |

---

## 4. OWASP Security Controls Implemented

1. **Registration Gate & SuperLobster Control Plane (`A01 Broken Access Control`)**: Genesis User #1 hatches freely on an empty instance; subsequent signups follow `.env DISABLE_SIGNUPS`, SuperLobster runtime `allow_signups`, or atomic single-use `inv_` invites. Every SQL query scopes by `owner_uuid = ?` (`404` on foreign IDs). `/superlobster` (`/api/admin/*`) has zero user-UI links, stays sealed (`503`) unless a strong `.env ADMIN_TOKEN` is set, and rejects `Bearer` tokens via isolated `hc_admin_session` `HttpOnly` cookies.
2. **Constant-Time Auth & Hash-Only Storage (`A02 Cryptographic Failures`)**: Raw `hu-`, `lb-`, and `api-` credentials are never persisted; key hashes verify via `crypto.timingSafeEqual()`.
3. **Zero Path Traversal (`A03 Injection`)**: User filenames are encrypted strings in SQLite and never touch `fs` paths; all blob filenames are server-verified UUIDv4 strings (`^[0-9a-f-]{36}$`).
4. **Pre-Stream DoS & Quota Guards (`A04 Insecure Design`)**: Upload initialization and chunk `PUT` endpoints reject oversized payloads (`HTTP 413`) via `Content-Length` and owner quota checks prior to buffering.
5. **Segregated Redacted Auditing (`A09 Security Logging`)**: Security events write to a physically separate `audit.sqlite` with automatic key/secret/filename redaction.
