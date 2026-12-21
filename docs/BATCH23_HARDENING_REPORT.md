# Alice — Batch 23 Hardening & Operational Reliability Report

**Base Production Commit:** `923d02e46575b982fb911cada64015ff7ddc9059` (fast-forwarded to `346fd20` on `origin/main`)  
**Target Integration Branch:** `alice/master-integration`

## 1. Production Integrity & Log Audit

- **Railway Health (`https://alice-server-production-4be3ccd5.up.railway.app/health`)**: Verified live `ok: true`, `providers: ["gemini", "openai"]`, `mock: false`, `photoReview: true`, `version.sha: "923d02e46575b982fb911cada64015ff7ddc9059"`.
- **GitHub Actions**:
  - `Alice for Windows` Run `50711054359` — completed `success` (2m19s).
  - `iOS build (unsigned IPA)` Run `50711054380` — completed `success` (15m46s).
  - Subsequent `main` pushes (`4361bf0`, `346fd20`) fast-forwarded cleanly onto `alice/master-integration`.
- **Open Pull Requests Preserved**: `#69` (`fix/beyondrep-canonical-name`), `#2` (`upgrade/one-tap`), `#1` (`server/gateway`) — left untouched; Codex retains Apple signing, TestFlight, and native WatchKit responsibilities.
- **Desktop Runtime Log (`%APPDATA%\Alice\alice.log`)**:
  - Confirmed auto-reload on deployment (`newer page b1f083c0e516, reloading while idle`).
  - Identified a real 30-second reconnect status flicker bug in `server/src/desktop/page.html`: `poll()` called `if (!session) waiting()` inside its `catch (e)` block, overwriting `"Reconnecting to Alice…"` with `"Ready..."` even while long-poll requests were failing.

## 2. Implemented Hardening Improvements

1. **Truthful Desktop Long-Poll Reconnect & Jittered Backoff (`server/src/desktop/page.html`)**:
   - Removed `if (!session) waiting()` from the `poll()` `catch` block so `"Reconnecting to Alice…"` remains visible until `/desktop/events` actually succeeds.
   - Restored `waiting()` only when recovering from prior failures (`const recovered = fails > 0; ... if (recovered && !session) waiting();`).
   - Added exponential backoff with jitter (`1500 * 1.4^n * [0.85..1.15]`, capped at 30s) and an immediate `window.addEventListener('online', ...)` heartbeat refresh.
2. **Pure Reliability, Idempotent Recovery & AI Cost Helpers (`src/reliabilityCore.ts`)**:
   - `backoffDelayMs`: bounded exponential backoff with jitter.
   - `classifyReconnectState`: truthful `connected` / `reconnecting` / `offline` state classification.
   - `isSafeIdempotentTask`: blocks automatic retry/resume of `screen` tasks and irreversible, financial, or external-communication goals (`buy`, `pay`, `send email`, `text`, `call`, `delete`, etc.).
   - `coalesceHistory`: deduplicates consecutive identical turns and bounds history turn count/character length to reduce AI token spend without losing recent context.
3. **Regression Tests (`test/reliabilityHardening.test.ts`)**:
   - Covers `backoffDelayMs`, `classifyReconnectState`, `isSafeIdempotentTask`, `coalesceHistory`, and verifies `server/src/desktop/page.html` `poll()` never calls `waiting()` in `catch`.

## 3. Consolidated Physical-Device Acceptance Checklist

*(Simulated/automated tests do not substitute for physical-device verification.)*

- [ ] **Windows Reboot Recovery**: Reboot PC, verify `Alice` starts with Windows (`--hidden`), connects automatically, and shows `"Online and remotely available"` on iPhone.
- [ ] **Locked-Screen Remote File Access**: Lock Windows (`Win+L`), browse/download an authorized file from iPhone `Files` tab, and verify interactive screen actions report `"Locked and interactive control unavailable"`.
- [ ] **Mouse Takeover**: Start an on-screen `do_task`, move the physical mouse, and confirm Alice stops within ~120ms (`"You took over. Task stopped."`).
- [ ] **iPhone-to-PC Throw & Return**: Swipe Alice up on iPhone to throw to PC, verify context arrives, then send back to phone.
- [ ] **Recall Roster Calls & Texts**: Import synthetic/test roster, verify `"Alice, call <Name>"` and `"Text <Name>..."` resolve without inventing numbers or leaking fields.
- [ ] **Calendar Leave-Over-Shift Read-Back**: Record leave for an officer already scheduled for a shift, verify conflict warning without hard-blocking, and confirm read-back matches saved event ID.
- [ ] **Flashlight & Shortcuts Integration**: Trigger `"Turn on flashlight"` and a named Siri Shortcut on iPhone.
- [ ] **Background Voice & Bluetooth Audio**: Lock iPhone or connect Bluetooth headset/glasses, test `"Hey Alice"` and interruption recovery.
- [ ] **Apple Watch Integration**: Test Watch companion build (Codex-signed TestFlight) for schedule/reminder/voice handoff.
