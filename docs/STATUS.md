# Alice / Sentinel AI — Current Status & Verification Truth

**Last updated:** 2026-12-29 (branch `feat/elite-alice-overhaul`)

This document separates **automated verification** from **physical device / production verification** so status claims stay strictly evidence-based.

## 1. Automated Verification (Verified via `npm run ci:verify`)

| Surface | Key Hardening & Capabilities | Automated Evidence |
| --- | --- | --- |
| **Cloud Server (`server/`)** | Zero-dep `node:sqlite` WAL store (`db.mjs`), non-deterministic v2 install tokens (`auth.mjs`), 409 anti-takeover registration, per-device revocable desktop tokens + `bootEpoch` resync + SSE (`/desktop/stream`), strict CSP (zero `'unsafe-inline'`, zero `innerHTML`), conservative budget enforcement on all paid routes, capability-filtered failover, GitHub OIDC `job_workflow_ref` + `jti` replay cache, streaming OTA + optional `GITHUB_TOKEN` auth | `npm test --prefix server` |
| **Windows Companion (`desktop-app/`)** | Main-process `gov.evaluate()` & `gov.isExcluded()` enforcement, true `emergencyStop()` + active child kill + `powerMonitor` lock-screen halt, pure-Node `searchText` (eliminating PowerShell injection), symlink-safe `realResolveTarget` + drive-root fix, Per-Monitor DPI-Aware v2 + multi-monitor coordinate mapping, request-ID framed UIA helper, bidirectional CalDAV `REPORT` pull + encrypted-only credentials, strict IPC sender verification, on-demand pointer rAF | `npm test --prefix desktop-app` |
| **Mobile App (`src/`, `App.tsx`)** | Hidden `.alice-internal` atomic storage + Keychain `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, SQLite WAL + FTS5 conversation log (`convoLog.ts`), bidirectional fact/note/preference sync with tombstones, merged HealthKit sleep intervals (`healthCore.ts`), typed risk tiers + `tel:911` Alert gate, O(1) incremental Opus glasses decoding, unified single-Canvas Skia `Orb`, calm Home layout (top-4 quick actions + lightweight `Surface` cards + active-section-only mounting), `ScreenErrorBoundary` | `npx tsc --noEmit` + full `test/*.test.ts` & `test/*.test.mjs` (UTC & `America/New_York`) + `stress.test.ts` |
| **CI/CD & Security Guards** | Unified `npm run ci:verify` runner, PR-only sandboxed `alice-self-repair.yml`, least-privilege workflow permissions, immutable draft-first desktop releases, expanded `secret-scan.mjs`, `plugins/` coverage in `ota-native-guard.mjs`, read-only Apple cert inventory | `scripts/secret-scan.mjs`, `scripts/wiring-guard.mjs`, `scripts/ota-native-guard.mjs`, `scripts/manual-testflight.py --self-test` |

## 2. Requires Physical / Owner Verification (Not Certified by CI Alone)

- **iPhone physical test:** Voice barge-in, background wake-word recovery, Home screen calm layout (`RMXWWFS21X0P`), single-Canvas Skia Orb frame rate, HealthKit merged sleep accuracy, and OTA manifest apply.
- **Windows PC physical test:** Multi-monitor HiDPI click accuracy (`100%` + `150%` DPI), lock-screen emergency stop + wake pause, native confirmation dialogs for critical actions, and `electron-updater` against signed installer.
- **Smart Glasses physical test:** Incremental Opus decoding latency and BLE reconnect recovery.
- **Production Owner Actions (Railway & GitHub Dashboards):**
  1. Set Railway env vars: `ALICE_DB_FILE=/data/alice.db` (on persistent volume), `ALICE_OWNER_INSTALL_IDS`, `GITHUB_TOKEN` (fine-grained read-only Releases token — required **before** making the GitHub repo private).
  2. Set GitHub Repository Variables/Secrets: `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID` (moved out of hardcoded YAML), and optional `ALICE_OTA_PRIVATE_KEY` + `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` for signed updates/installers.
  3. Enable GitHub Branch Protection on `main` (require `Alice development validation` PR checks, disallow force-push) and Secret Scanning / Push Protection.
  4. Rotate `SERVER_SECRET` and API keys once the repo is flipped private.
