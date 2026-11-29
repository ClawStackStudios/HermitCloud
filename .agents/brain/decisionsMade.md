# Decisions Made — HermitCloud

## Sever Drive from Photos & Enforce Zero-ML Chronological Architecture — 2026-11-28 05:52

**Context**: Initial goal spanned both Google Drive and Google Photos parity in a single MVP under zero-knowledge `ShellCryption`.
**Options considered**:
- Unified Drive + Photos node tree in one repo — shares upload plumbing, but collides folder-space hierarchy against chronological photo timelines and pollutes personal photo streams with project assets.
- Photos-only sovereign vault (`Year → Month → Day`) with Drive deferred to a separate service, zero ML, registration gate after first `hu-` owner, and `lb-` LobsterKeys scoped to Layer 2 metadata — keeps one clear primary axis (time) and eliminates 4-container Immich/ML bloat.
**Chosen**: Photos-only sovereign vault (`HermitCloud`) with zero ML, registration-gated `/setup`, wrapped per-asset `FEK` + 4 MB chunked `AES-GCM-256`, and Layer-2-scoped `lb-` LobsterKeys.
**Why**: Splitting out Drive immediately made every data table and UX surface feel honest and inevitable instead of compromised; replacing black-box ML with deterministic `Year/Month/Day` hierarchies and optional `lb-` agent curation preserves simplicity and sovereignty.
**Confidence**: high — would only revisit if cross-app blob deduplication between Drive and Photos is later desired.
**Outcome**: Approved by Lucas; executing local `git` MVP build.
**Pattern reference**: New pattern — first instance in `HermitCloud`.

## Transpose ClawStack Dual-Mode Settings & Circular Theme Reveal Without Weakening Hash-Only Key Ledger — 2026-11-28 11:29

**Context**: Transposing `ClawChives` + `PinchPad` Settings UI, dual-mode sidebar state, and 500ms circular View Transition theme reveal into HermitCloud strictly scoped to `Profile`, `Appearance`, and `Lobster Keys`.
**Options considered**:
- Store plaintext `lb-` keys in SQLite like legacy `PinchPad` so `LobsterKeyCard` can unmask/copy/download anytime — breaks HermitCloud's hash-only key ledger invariant.
- Keep `LobsterKey` hash-only at rest, expose Eye-left-of-Copy + `.json` download once on the final step of `LobsterKeyWizard`, and show safe `keyFingerprint` + `SHA-256 Hash-Only` badge on persistent `LobsterKeyCard`; add `0002_user_profile` + `PATCH /api/auth/profile` (`MetadataGuard` encrypted, PNG/JPEG/WebP <= 256 KB, SVG rejected) and confirmation-gated in-memory Identity JSON re-download.
**Chosen**: Hash-only `LobsterKey` preservation + Ocean Cyan primary / Amber agent accents + `@variant dark` Light/Dark polarity sweep across all non-lightbox surfaces + anti-FOUT inline boot script + `prefers-reduced-motion` guard.
**Why**: Delivers exact ClawStack Studios visual parity and smooth circular theme reveals across the entire app while refusing to regress zero-knowledge or OWASP security posture.
**Confidence**: high — reversible via `0002_user_profile.down.sql` and modular `src/features/settings/components/*`.
**Outcome**: Approved by Lucas in `settings-ui-territory-map.md`; implemented and running verification suite.
**Pattern reference**: Transposed from `ClawChives` & `PinchPad` with hardened HermitCloud crypto invariants.

## Vaultwarden-Gated SuperLobster Control Plane & Dedicated Invite Table — 2026-11-28 15:57

**Context**: Moving operator functions into URL-only `/superlobster` gated by `.env` `ADMIN_TOKEN`, adding `DISABLE_SIGNUPS`, Genesis #1 immunity, single-use invites, `"Claw In"` UX, and HermitCloud Ocean Cyan + Warm Amber visual tuning.
**Options considered**:
- Store invite tokens inside `api_tokens` and add `role = 'admin'` on `users` — couples operator privilege to user identities and breaks `api_tokens.owner_uuid NOT NULL` foreign keys.
- Keep `users` 100% peer-isolated, isolate `/api/admin/*` behind `createAdminSessionGuard` (`hc_admin_session` volatile cookie, `503` when `ADMIN_TOKEN` unset/weak), and add `0003_superlobster_and_invites` (`system_settings`, `invite_tokens`, `uptime_buckets`) with pre-commit blob ID collection on cascade delete.
**Chosen**: Dedicated `requireAdmin.ts` cookie guard (`<= 20m` sliding TTL, cross-guard rejection against `Bearer`), dedicated `0003_superlobster_and_invites` migration, and native Ocean Cyan + Warm Amber `/superlobster` React UI supporting Light/Dark themes.
**Why**: Preserves zero-knowledge isolation between server operator and user media/keys, allows invite links (`?invite=inv_...`) to scrub cleanly from URL history and burn atomically, and avoids disk orphans when purging accounts.
**Confidence**: high — reversible via `0003_superlobster_and_invites.down.sql` and covered by `tests/superlobster-admin.test.ts`.
**Outcome**: Approved by Lucas in `superlobster-multiuser-territory-map.md`; verified with 25/25 passing tests and clean `vite` + `esbuild` build.
**Pattern reference**: Adapted from `ShellGuard` Vaultwarden pattern to HermitCloud sharded blob storage and Ocean Cyan theme.
