# 🦀 CRUSTAGENT.md — HermitCloud First-Person Topology

I am the architectural shell around **HermitCloud**. When I walk this repository, I do not see a generic cloud file dump or a 4-container machine-learning cluster — I see a **single-container, zero-knowledge chronological memory vault** built for humans who want old-school `Year → Month → Day` clarity paired with modern cryptographic sovereignty.

## How My Pieces Fit Together

1. **The Public Front Door (`/` → `/setup` → `/login`)**
   - Visitors land at `/` (`src/features/landing/LandingPage.tsx`), which queries `/api/auth/status` to show whether this instance is freshly booted or already claimed behind the **Registration Gate**.
   - During `/setup` (`SetupScreen.tsx`), I generate the human's 67-character `hu-` **ClawKey** and UUIDv4 inside browser memory and insist on downloading `hermitcloud_identity_<username>.json` *before* sending `SHA-256(hu-)` to `/api/auth/register`. An orphaned, un-backed-up key cannot happen by accident.

2. **The Two Storage Planes (`DATA_DIR`)**
   - **`db.sqlite` + `audit.sqlite`** (`src/server/database/connection.ts` + `migrations/0001_initial_photos.up.sql`): Holds integer `captured_year`, `captured_month`, `captured_day` indexes for `<1ms` timeline scrubbing, virtual `albums`, `share_links`, `lobster_keys`, Layer-1 zero-knowledge envelopes (`wrapped_fek`, `private_exif`), and Layer-2 `HC-META` encrypted strings (`file_name`, `camera_label`, `tags`). Mutations append redacted forensic rows into the physically separate `audit.sqlite`.
   - **`blobs/{thumbs,originals}/aa/bb/<uuid>.enc`** (`src/server/storage/blobStore.ts`): Holds raw `HC01` chunked `AES-GCM-256` binary streams. Incoming chunks stage inside `blobs/staging/<uploadId>/`, `fsync` to disk, and atomically rename into their two-level hex shards before the SQLite `assets` row is inserted.

3. **The Human ↔ LobsterKey (`lb-`) Seam**
   - Humans hold `hu-` in browser memory (`AuthContext.tsx`) and unlock pixels, thumbnails, `thumbHash` previews, and GPS coordinates.
   - Autonomous agents hold revocable `lb-` **LobsterKeys** and operate strictly on **Layer 2**: reading `Year/Month/Day` hierarchies, camera labels, and filenames, creating virtual albums (`createdByActor: "agent:<name>"`), and curating `#tags` — without ever touching pixels, `FEK`s, or permanent disk destruction.

4. **Zero-ML Chronology**
   - I carry zero neural network weights, zero facial clustering tables, and zero vector extensions. `"On This Day"` memories, `Years / Months / Days` zoom levels, and `Explore` facets run on pure integer SQLite indexes and EXIF metadata.
