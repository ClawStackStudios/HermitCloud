<div align="center">

<img src="./public/assets/hermitcloud-logo.jpg" alt="HermitCloud©™ — Zero-Knowledge Sovereign Photo & Video Vault" width="560" />

# 🐚 HermitCloud

```text
██╗  ██╗███████╗██████╗ ███╗   ███╗██╗████████╗ ██████╗██╗      ██████╗ ██╗   ██╗██████╗ 
██║  ██║██╔════╝██╔══██╗████╗ ████║██║╚══██╔══╝██╔════╝██║     ██╔═══██╗██║   ██║██╔══██╗
███████║█████╗  ██████╔╝██╔████╔██║██║   ██║   ██║     ██║     ██║   ██║██║   ██║██║  ██║
██╔══██║██╔══╝  ██╔══██╗██║╚██╔╝██║██║   ██║   ██║     ██║     ██║   ██║██║   ██║██║  ██║
██║  ██║███████╗██║  ██║██║ ╚═╝ ██║██║   ██║   ╚██████╗███████╗╚██████╔╝╚██████╔╝██████╔╝
╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝╚═╝     ╚═╝╚═╝   ╚═╝    ╚═════╝╚══════╝ ╚═════╝  ╚═════╝ ╚═════╝ 
                               ~ ClawStack Studios©™ ~
```

*Old-School Chronological Photo Storage (`Year → Month → Day`) · Modern Zero-Knowledge Encryption · Zero Machine Learning · Optional LobsterKey Agent Curation.*

<br/>

[![Version](https://img.shields.io/badge/Version-v0.1.0-06b6d4?style=for-the-badge)](./ROADMAP.md)
[![Zero-Knowledge](https://img.shields.io/badge/Vault-Zero_Knowledge-f43f5e?style=for-the-badge)](./SECURITY.md)
[![Machine Learning](https://img.shields.io/badge/Machine_Learning-ZERO-10b981?style=for-the-badge)](./AGENTS.md)
[![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite_6-646CFF?style=for-the-badge&logo=vite&logoColor=FFD62E)](https://vite.dev/)
[![TailwindCSS](https://img.shields.io/badge/Tailwind_v4-38BDF8?style=for-the-badge&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)](./Dockerfile)
[![Unraid](https://img.shields.io/badge/Unraid-Template-f59e0b?style=for-the-badge)](./unraid/hermitcloud.xml)
[![SQLite](https://img.shields.io/badge/SQLite_WAL-07405E?style=for-the-badge&logo=sqlite&logoColor=white)](./ARCHITECTURE.md)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-3b82f6?style=for-the-badge)](#)

</div>

---

## 📌 Overview

<p align="center">
  <img src="./public/assets/hermitcloud-feature-graphic.jpg" alt="HermitCloud Zero-Knowledge Photo Vault Feature Showcase" width="100%" />
</p>

**HermitCloud** is a self-hosted, single-container Google Photos / Immich alternative built on **ClawStack Studios©™** invariants:

- 📅 **Pure Chronological Clarity (`Year → Month → Day`)** — Justified aspect-ratio rows, a fast right-edge `Year · Month` time scrubber, `"On This Day"` calendar memories, virtual Albums, Favorites, Archive, and soft-delete Trash.
- 🚫 **Zero Machine Learning Ever** — No facial recognition biometrics, no CLIP vector databases, no heavy Python ML sidecars burning idle RAM.
- 🔐 **Envelope-Wrapped Chunked ShellCryption©™ (`HC-STREAM-v1`)** — Every photo and video gets its own random 256-bit `FEK` wrapped under your `hu-` **ClawKey**, with `360px` WebP thumbnails, `thumbHash` previews, GPS coordinates, and 4 MB media chunks encrypted **in your browser** before upload. Includes a pure-TypeScript WebCrypto fallback so plain-HTTP Unraid LAN (`http://192.168.x.x:6767`) works out of the box.
- 🦞 **Optional Layer-2 LobsterKeys©™ (`lb-`)** — Want an AI agent to organize trips into albums or tag camera gear? Mint a scoped, revocable `lb-` key (`canRead`, `canWrite`, `canEdit`, `canDelete`) that sees Layer-2 metadata only — never pixels or GPS. Don't want agents? Never mint a key.
- 📦 **Google Takeout Ready** — Automatically pairs `.supplemental-metadata.json` sidecar files on drag-and-drop and skips duplicate uploads via owner-keyed `HMAC-SHA256`.

---

## 🏗️ Architecture

```mermaid
flowchart LR
    classDef browser fill:#0c4a6e,stroke:#38bdf8,stroke-width:2px,color:#f0f9ff;
    classDef api fill:#1e293b,stroke:#94a3b8,stroke-width:2px,color:#f8fafc;
    classDef store fill:#064e3b,stroke:#34d399,stroke-width:2px,color:#ecfdf5;

    subgraph Client ["Browser (Zero-Knowledge Boundary)"]
        UI["React + Tailwind Timeline\n(Years · Months · Days + Lightbox)"]:::browser
        ENC["Client Ingestion & Crypto\n(EXIF + 360p WebP + FEK + 4MB HC01 Chunks)"]:::browser
    end

    subgraph Server ["Single Docker Container (Port 6767)"]
        GW["Express 5 Carapace API\n(Registration Gate · Bearer api-* · MetadataGuard)"]:::api
        DB[("db.sqlite + audit.sqlite\n(Chronological Indexes + Wrapped FEKs)")]:::store
        BLOBS[("data/blobs/{thumbs,originals}\n(Sharded Ciphertext *.enc)")]:::store
    end

    UI --> ENC
    ENC -->|"Ciphertext + SHA-256 Key Hashes Only"| GW
    GW --> DB
    GW --> BLOBS
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for ASCII construction blueprints and [SECURITY.md](./SECURITY.md) for the cryptographic specification.

---

## 🚀 Quickstart Instructions

### Option A: Docker Compose (Recommended for Self-Hosting / Unraid)

```bash
# 1. Generate a 32-byte Layer-2 SQLite MetadataGuard key (recommended)
export DB_ENCRYPTION_KEY="$(openssl rand -base64 32)"

# 2. Build and launch the single container
docker compose up -d --build

# 3. Verify container health
curl -s http://localhost:6767/api/health
```

Open **[http://localhost:6767](http://localhost:6767)** → click **Hatch Your Identity →** → download `hermitcloud_identity_<username>.json` → confirm to lock the **Registration Gate**.

<details>
<summary><strong>Standalone <code>docker run</code> Command (Copy-Paste Ready)</strong></summary>

```bash
docker build -t hermitcloud:local .

docker run -d \
  --name hermitcloud \
  --restart unless-stopped \
  -p 6767:6767 \
  -e PUID=1000 \
  -e PGID=1000 \
  -e DISABLE_SIGNUPS=false \
  -e ADMIN_TOKEN="" \
  -e MAX_ASSET_MB=5120 \
  -e LIBRARY_QUOTA_MB=204800 \
  -e DB_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
  -v "$(pwd)/data:/app/data" \
  hermitcloud:local
```

> **Unraid Tip**: Use [`./unraid/hermitcloud.xml`](./unraid/hermitcloud.xml) (pre-configured with `PUID=99`, `PGID=100`, `/mnt/user/appdata/hermitcloud:/app/data`, and the HermitCloud icon). Back up the entire `appdata/hermitcloud` folder (`db.sqlite`, `audit.sqlite`, and `blobs/` together) and store `DB_ENCRYPTION_KEY` + your `hu-` JSON file separately!

</details>

---

### Option B: Local Development (`npm run`)

Requires **Node.js 20+** and **npm 10+**:

```bash
# 1. Install dependencies
npm install

# 2. Copy environment configuration
cp .env.example .env

# 3. Start twin dev servers (Vite UI on :6767 + Express API on :6868)
npm run scuttle:dev-start

# Stop twin dev servers cleanly
npm run scuttle:dev-stop
```

<details>
<summary><strong>All Available <code>npm run</code> Scripts</strong></summary>

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts Vite HMR frontend on `http://localhost:6767` (proxies `/api` to `:6868`) |
| `npm run dev:server` | Starts Express 5 API with `tsx watch` on `http://localhost:6868` (`DATA_DIR=./data-dev`) |
| `npm run scuttle:dev-start` | Launches both backend and frontend concurrently |
| `npm run scuttle:dev-stop` | Terminates lingering processes on ports `6767` and `6868` |
| `npm run lint` | Runs strict TypeScript verification (`tsc --noEmit`) |
| `npm test` | Executes all unit + vertical-slice API tests (`tsx --test tests/*.test.ts`) |
| `npm run build` | Bundles production Vite SPA (`dist/`) and server (`dist/server.cjs`) |
| `npm start` | Runs single-port production bundle on `http://localhost:6767` |

</details>

---

## ⚙️ Environment Variables

<details>
<summary><strong>Expand Full Environment Reference</strong></summary>

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` (`production` in Docker) | Runtime environment mode |
| `PORT` | `6868` dev / `6767` prod | HTTP listen port (serves both SPA + API in production) |
| `DATA_DIR` | `./data` (`/app/data` in Docker) | Root persistence folder for `db.sqlite`, `audit.sqlite`, and `blobs/` |
| `DB_ENCRYPTION_KEY` | `""` *(passthrough)* | Base64 32-byte key enabling `HC-META` AES-256-GCM encryption on Layer-2 SQLite columns |
| `DISABLE_SIGNUPS` | `false` | When `true`, forces Invite-Only onboarding after Genesis User #1 (overrides runtime toggle) |
| `ADMIN_TOKEN` | `""` *(sealed)* | &ge;16-char token arming the URL-only `/superlobster` console (`HTTP 503` when unset/weak) |
| `MAX_ASSET_MB` | `5120` (5 GB) | Per-file upload ceiling (`1`–`20480` MB); breaches fail pre-stream with `HTTP 413` |
| `LIBRARY_QUOTA_MB` | `204800` (200 GB) | Per-owner storage quota (`10`–`10485760` MB) |
| `TOKEN_TTL_MINUTES` | `1440` (24h) | Bearer `api-` session token lifetime in minutes |
| `TRUST_PROXY` | `false` | Set `true` behind Caddy / Nginx / Traefik reverse proxies |
| `CORS_ORIGIN` | *(LAN-open)* | Optional comma-separated list of allowed origins |
| `PUID` / `PGID` | `1000` / `1000` | Independent container UID/GID remapping on startup |

</details>

---

## 🔌 REST API & LobsterKey (`lb-`) Reference

<details>
<summary><strong>Expand Endpoint Matrix</strong></summary>

All responses return `{ "success": true, "data": ... }` or `{ "success": false, "error": "...", "message": "..." }`.

| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Healthcheck (`zeroKnowledge: true`, `machineLearning: false`) |
| `GET` | `/api/public/signup-status` | Public | Unified signup gate state (`initialized`, `signupsAllowed`, `inviteValid`) |
| `GET` | `/api/auth/status` | Public | Alias of signup gate evaluator (`initialized`, `signupsAllowed`, `registrationOpen`) |
| `POST` | `/api/auth/register` | Public (Gated) | Register UUID + username + `SHA-256(hu-)` (Genesis #1 open, else gate/single-use `inviteToken`) |
| `POST` | `/api/auth/token` | Public | Exchange `SHA-256(hu- \| lb-)` for an `api-` bearer token |
| `GET` | `/api/auth/me` | Bearer | Current principal profile, avatar & storage usage |
| `PATCH` | `/api/auth/profile` | `requireHuman` | Update Display Name & PNG/JPEG/WebP avatar (`<= 256 KB`, `MetadataGuard` encrypted) |
| `POST` | `/api/auth/logout` | Bearer | Revoke current `api-` bearer session |
| `POST / GET / POST` | `/api/admin/{auth,verify,logout}` | `requireAdmin` (Cookie) | SuperLobster Vaultwarden token exchange (`hc_admin_session` HttpOnly cookie, 20m TTL) |
| `GET / DELETE` | `/api/admin/users`, `/users/:uuid` | `requireAdmin` | Non-PII user directory & confirmed cascade purge with `.enc` blob reclamation |
| `GET / POST / DELETE` | `/api/admin/invites` | `requireAdmin` | Mint or revoke single-use `inv_` onboarding invite tokens |
| `GET / PATCH / POST` | `/api/admin/{status,settings,uptime,audit,backup,backups}` | `requireAdmin` | Telemetry, runtime settings, segregated `audit.sqlite` logs & `.backup()` snapshots |
| `GET / POST` | `/api/agent-keys` | `requireHuman` | List or mint scoped `lb-` LobsterKeys |
| `PATCH` | `/api/agent-keys/:id/revoke` | `requireHuman` | Immediately revoke an `lb-` key & kill active agent tokens |
| `DELETE` | `/api/agent-keys/:id` | `requireHuman` | Remove LobsterKey record |
| `GET` | `/api/timeline/hierarchy` | `canRead` | Nested `Year → Month → Day` counts + library summary |
| `GET` | `/api/timeline/memories` | `canRead` | Prior-year `"On This Day"` assets |
| `GET` | `/api/timeline/facets` | `canRead` | Camera bodies, `#tags`, and `image` vs `video` counts |
| `POST` | `/api/uploads/check-dedup` | `requireHuman` | Check keyed `HMAC-SHA256` digests before uploading |
| `POST` | `/api/uploads/init` | `requireHuman` | Pre-stream quota check & staging session creation |
| `PUT` | `/api/uploads/:id/thumb` | `requireHuman` | Upload encrypted `360px` WebP stream |
| `PUT` | `/api/uploads/:id/chunk/:i` | `requireHuman` | Stream 4 MB `HC01` ciphertext chunk |
| `POST` | `/api/uploads/:id/complete` | `requireHuman` | Atomic `fsync` + rename + `MetadataGuard` DB commit |
| `GET` | `/api/assets` | `canRead` | Filter by `view`, `year`, `month`, `day`, `albumId`, `camera`, `tag`, `q` |
| `POST` | `/api/assets/batch` | `canEdit` | Batch `favorite`, `archive`, `trash`, `restore`, `addTag`, `removeTag` |
| `DELETE` | `/api/assets/trash/empty` | `requireHuman` | Crash-safe SQLite delete + physical `.enc` disk unlink |
| `GET` | `/api/assets/:id/{thumb,original}` | `requireHuman` | Stream ciphertext (`HTTP 206` Range supported) |
| `PATCH / DELETE` | `/api/assets/:id` | `canEdit` / `canDelete` | Update metadata/dates/tags or move to soft Trash |
| `GET / POST` | `/api/albums` | `canRead` / `canWrite` | List or create virtual Albums |
| `GET / PATCH / DELETE` | `/api/albums/:id` | `canRead` / `canEdit` / `canDelete` | Inspect, update, or remove Album |
| `POST / DELETE` | `/api/albums/:id/assets` | `canEdit` | Attach or detach assets in an Album |
| `POST / GET / DELETE` | `/api/shares` | `requireHuman` | Reserve token, mint `#fragment` share link, list, or revoke |
| `GET` | `/api/public/shares/:token` | Public (`no-referrer`) | Public metadata + wrapped `ShareKey` envelopes |

</details>

---

## 📚 Living Documentation Suite

- [`AGENTS.md`](./AGENTS.md) — Core invariants & repository seams
- [`CRUSTAGENT.md`](./CRUSTAGENT.md) & [`src/CRUSTAGENT.md`](./src/CRUSTAGENT.md) — First-person system & code-level narratives
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — ASCII blueprints & ingestion sequence diagrams
- [`SECURITY.md`](./SECURITY.md) — ClawKeys©™, ShellCryption©™, `HC-STREAM-v1`, & OWASP controls
- [`ROADMAP.md`](./ROADMAP.md) — Shipped baseline & future milestones
- [`CONTRIBUTING.md`](./CONTRIBUTING.md) — Granularity rules, git attribution, & test suite guide
