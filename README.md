# Alice (Sentinel AI)

A cross-platform personal AI assistant spanning **iPhone / Android & Smart Glasses**, a **Node.js 24 + SQLite WAL cloud gateway**, and a **Windows Electron desktop companion**.

> Honest status and verification evidence: see **[docs/STATUS.md](docs/STATUS.md)** and **[docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md)**.

## Architecture

```
 Smart Glasses / Wearables            Mobile App (Expo / React Native)              Cloud Gateway (Railway)
 ──────────────────────────           ────────────────────────────────              ───────────────────────
 BLE 56FF/57FF/FA00 (status) ──────▶  App.tsx + src/screens/*                       server/src/index.mjs
 BLE FEF5 firmware update   ──╳──     src/live.ts        OpenAI / Gemini Live       • SQLite WAL persistence (db.mjs)
 Classic BT / Opus stream   ◀──────▶  src/convoLog.ts    SQLite WAL + FTS5          • Non-deterministic v2 install tokens
 USB media (read-only)      ──────▶   src/storage.ts     hidden .alice-internal     • Hard budget & failover enforcement
                                      src/syncClient.ts  bidirectional tombstones   • Per-device desktop tokens + SSE
                                      src/actionPolicyCore.ts  typed risk tiers     • Self-hosted Expo OTA (ota.mjs)

                                      Windows Desktop Companion (desktop-app/)
                                      ────────────────────────────────────────
                                      • Persistent orb, tray, panel & multi-monitor HiDPI engine
                                      • Main-process governance, emergency stop & lock-screen pause
                                      • Safe file tools, bidirectional CalDAV, background browser
                                      • Modular CSP-strict web console (server/src/desktop/app.js)
```

## Quick Start & Verification

Requires **Node.js 24+**.

```bash
npm ci && npm ci --prefix desktop-app
npm run ci:verify
```

Individual suites:
```bash
npx tsc --noEmit                 # TypeScript check
npm test --prefix server         # Server hardening, auth, sync, desktop & OTA tests
npm test --prefix desktop-app    # Windows companion governance, files, calendar & security tests
node scripts/secret-scan.mjs     # Secret & credential scanner
node scripts/wiring-guard.mjs    # Verifies every src/ & server/src/ module is reachable
node scripts/ota-native-guard.mjs # Verifies JS-only OTA safety against ota/native.json
```

## Builds & Releases

- **Mobile (iOS / Android / OTA):** `.github/workflows/ios-build.yml` — JS-only pushes to `main` ship via OTA; native changes trigger iOS/Android builds and TestFlight uploads (see `docs/TESTFLIGHT.md` and `docs/OTA_UPDATES.md`).
- **Windows Desktop:** `.github/workflows/desktop-build.yml` — publishes immutable versioned releases and updates `alice-desktop-latest` atomically.
- **PR Validation:** `.github/workflows/alice-validation.yml` — runs `npm run ci:verify` on every PR.
- **Self-Repair:** `.github/workflows/alice-self-repair.yml` — sandboxed Codex repair workflow that verifies patches in a read-only job and always opens a PR for review.

## PC Diagnostic Tools (`pc-tools/`)

Read-only helper scripts for smart glasses diagnostics and USB backup:
- `glasses_backup.py` (set `G2_USB_SERIAL` or auto-detect CherryUSB MSC drive)
- `ble_scan.py`, `gatt_dump.py`, `notify_listen.py` (pass BLE MAC via CLI arg or `G2_BLE_ADDR`)
- `check_media.py`, `mp4_info.py`, `inspect_ipa.py`

Not affiliated with the glasses manufacturer or the Wheat Pro app.
