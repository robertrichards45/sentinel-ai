# Alice Master Integration — Release Readiness & Acceptance Report (Batch 20)

**Branch:** `alice/master-integration` (branched from `origin/main` @ `5eb8e41`)
**Date:** 2026-12-20

## 1. Architecture & Release Candidate Summary
- **Windows Desktop (`desktop-app/` v1.18.0)**: Ships via `.github/workflows/desktop-build.yml` (`Alice-Setup.exe` + `latest.yml` auto-update). Includes floating orb, DPAPI-encrypted iCloud CalDAV cache (`calendar.js`), scoped file explorer (`files.js`), governance/autonomy/audit (`governance.js`), lock-state heartbeats, and expanded desktop panel (`page.html`).
- **Gateway Server (`server/`)**: Deploys to Railway on merge to `main`. Includes `anthropic` & `ollama` providers alongside `gemini` & `openai`, USD spending budgets & emergency stop (`budgetStore.mjs`), bidirectional sanitized sync (`sync.mjs`), SHA-256 single-consume file relay (`fileRelay.mjs`), and device revocation (`desktop.mjs`).
- **Mobile (`src/`)**: Zero native module or `app.json` edits vs `origin/main` (`runtimeVersion: "3"`). Compatible with Expo OTA updates (`ota-publish.mjs`) once merged to `main`; Apple Watch WatchKit target remains a separate Xcode/Codex native build item.

## 2. Security, Privacy & Reliability Audit
- **Authentication & Device Revocation**: Install tokens (`HMAC-SHA256`), desktop tokens (`dsk.<installId>.<hmac>`), and `revokeDesktopDevice` verified end-to-end in `server/test/e2eIntegration.test.mjs` (`401` on revoked token).
- **Secret Redaction**: `sync.mjs` strips `password|secret|token|apiKey|privateKey|credential|auth` keys and redacts inline API keys/Bearer tokens. `scripts/secret-scan.mjs` passes across 354+ files with zero hardcoded personal/work emails or keys.
- **Backup Integrity**: `src/backupCore.ts` upgraded to **SHA-256** integrity verification + optional **HMAC-SHA256** cryptographic tamper protection (`test/backupCore.test.ts`).
- **AI Spending & Idle Cost**: `budgetStore.mjs` enforces daily/weekly/monthly/project USD caps and `emergencyStop` (`429` cutoff verified in E2E). Idle heartbeats, directory browsing, file transfers, calendar sync, and universal search consume **zero AI credits**.
- **Calendar & Personnel Scheduling**: `evaluateCalendarConflicts` permits simultaneous leave for different employees and leave-over-scheduled-shift while blocking exact duplicates; `actions.ts` verifies created events on read-back.
- **Recall Roster Data Minimization**: `recallRosterCore.ts` & `recallRoster.ts` retain only `name` + `phones`, discard SSN/DOB/address/email/clearance, log metadata-only counts, and delete Alice's temporary import file in `try/finally`.

## 3. Consolidated Physical-Device Acceptance Checklist (Owner Hardware)

| # | Platform | Scenario | Expected Result |
| --- | --- | --- | --- |
| 1 | Windows PC | Install/update `Alice-Setup.exe` & reboot | Orb appears bottom-right; background companion reconnects without opening main window; `alice.log` records start reason. |
| 2 | Windows PC | Lock screen (`Win+L`), request file from iPhone | Device state shows `locked_background_only`; file download succeeds; interactive desktop control reports unavailable. |
| 3 | Windows PC | Mouse takeover & `Ctrl+Alt+X` during task | Moving mouse or pressing `Ctrl+Alt+X` stops task within 1 s. |
| 4 | iPhone ↔ PC | Cellular remote file retrieval ("find Word doc on my computer") | Real `.docx` retrieved with SHA-256 verified, opens via Quick Look/Share. |
| 5 | iPhone ↔ PC | Alice Throw ("move to my computer" / swipe up) | Orb bursts on PC; conversation continues with synced memory; send-back returns turns to iPhone. |
| 6 | iPhone | "Put Clark and Johnson on leave tomorrow" + "Put Clark on leave tonight" | Both leave entries created; leave-over-shift permitted with warning; recurring shift preserved; read-back verified. |
| 7 | iPhone | Import recall roster CSV, "Call Fultz", "Text John Doe" | Temp copy deleted; SSN/DOB discarded; `"False"` resolves to `Fultz`; duplicate `"John Doe"` asks with last 4 digits. |
| 8 | iPhone | "Turn on my flashlight" vs "Delete unused apps" | Flashlight turns on & verifies; app deletion honestly explains iOS restriction & offers Offload Unused Apps. |
| 9 | Apple Watch | Native WatchKit target (Codex/Xcode) | Requires dedicated WatchKit target build; currently `Not started` in Expo CNG repo. |

## 4. Rollback Procedures
- **Mobile OTA**: Revert commit on `main` or set bad `alice-ota-<run>` GitHub prerelease to Draft (see `docs/ALICE_RECOVERY.md`).
- **Railway Server**: Redeploy previous successful deployment in Railway `alice-server` service, then revert bad commit on `main`.
- **Windows Desktop**: Re-publish previous `Alice-Setup.exe` / `latest.yml` to `alice-desktop-latest` release.

## 5. Exact Merge & Deployment Sequence (Owner-Approved)
1. **Merge**: Merged `alice/master-integration` (`923d02e46575b982fb911cada64015ff7ddc9059`) → `main`.
2. **Railway (`server/`)**: Auto-deploy triggered on `main`; verify `GET https://alice-server-production-4be3ccd5.up.railway.app/health` reports `version.sha = 923d02e46575b982fb911cada64015ff7ddc9059`.
3. **Windows Desktop (`desktop-app/`)**: Workflow `Alice for Windows` run `50711054359` building `Alice-Setup.exe` + `latest.yml` for `alice-desktop-latest`. NSIS (`perMachine: false`, `installer.nsh`) preserves `%APPDATA%\Alice` user data/settings across upgrades.
4. **Mobile OTA & iOS (`src/`)**: Workflow `iOS build (unsigned IPA)` run `50711054380` building OTA `alice-ota-50711054380` (`runtimeVersion: "3"`) and IPA `alice-build-50711054380`. Codex handles any future native WatchKit/TestFlight builds.
