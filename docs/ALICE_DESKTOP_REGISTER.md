# Alice desktop development register

Owner directive: "ALICE — MASTER DESKTOP INTELLIGENCE OVERHAUL" (Dec 18, 2026). This register tracks every
requirement in it. Statuses: **Not started · In development · Implemented · Automated testing passed ·
Real-device verification passed · Blocked · Complete**. Nothing is marked complete because code exists.
"Real-device" means checked on Robert's Windows PC or iPhone, and nothing has been yet unless stated.

Last updated: 2026-12-18 (Windows app 1.6.0: updates itself).

## Where things live

| Part | Path | Ships by |
| --- | --- | --- |
| Windows app (orb, tray, panel host, PC actions, input, overlay) | `desktop-app/` | GitHub "Alice for Windows" workflow → release `alice-desktop-latest`; from 1.6 the app updates itself (electron-updater, checks every 3 h, installs silently when idle). One installer only: `Desktop\Alice Setup.exe`, replaced in place. |
| Desktop brain (conversation, voice, tools, task loop) | `server/src/desktop/page.html` | Railway deploy of `server/` (reaches the app without reinstalling) |
| Pairing, throw/return relay, AI gateway | `server/src/desktop.mjs`, `server/src/index.mjs` | Railway |
| iPhone throw/return, pairing card | `src/desktop.ts`, `src/screens/DesktopCard.tsx`, `src/screens/Assist.tsx` | Over-the-air update (runtime 3) |

## Status by section

| # | Requirement | Status | Notes / tests |
| --- | --- | --- | --- |
| 2 | Inspect repo, preserve working features, keep a register | Implemented | This file. Phone app, server, OTA, TestFlight pipeline untouched except where listed. |
| 3 | Big chat window no longer the default | Implemented | App 1.3: the page runs in a hidden frameless panel; only the orb shows. |
| 4 | Floating orb ~44 px, bottom-right above taskbar, transparent, purple, particle style | Implemented | `orb.html`, `placement.js` (tests: corner above taskbar). Window is 2× the orb for glow/ring. |
| 5 | (1.5: orb never hides on its own; full-screen hiding is opt-in; re-asserts on-top every 20 s and after unlock/resume; fails visible if the window check stops) Always on top, drag, saved position, size, transparency, multi-monitor, snapping, taskbar/DPI aware, monitor unplug, auto-hide, full-screen aware, gaming/presentation, click-through, no taskbar entry, no focus stealing | Implemented (most) | Drag + snap + per-monitor saved spot + unplug fallback + full-screen hide (tests in `placement.test.js`). Size 32/44/64, opacity 100/75/50, click-through, hide orb in orb menu. `focusable:false`, `skipTaskbar`. Separate "presentation mode" toggle not added (full-screen hide covers slideshows). |
| 6 | Status visuals tied to real state | Implemented | standby, listening, thinking, speaking (voice-level driven), executing (ring during tasks), monitoring (drawn, not yet triggered by a feature), approval (amber, on every confirm), error (drawn; not yet raised by failures), privacy (gray), paused, transfer burst (on real throw arrival / send-back). |
| 7 | Click orb → compact panel; collapses on outside click unless pinned; voice: minimize / show conversation / hide / come back | Implemented | Panel beside the orb, hides on blur, pin in orb menu. `ui` tool for show/hide panel, hide/show orb, send to phone. Panel lists conversation + text box; tasks list, usage, memory management not in the panel yet. |
| 8 | Start with Windows, tray, background, recovery (crash, sleep/wake, network), shortcuts, hide/pause/stop/exit | Implemented (partly) | Login item, tray menu, page reload on crash/fail, re-place orb on resume, page reconnect loop. Shortcuts Ctrl+Alt+A panel, Ctrl+Alt+Space talk, Ctrl+Alt+X stop (stored in settings; no settings UI yet). Microphone/audio-device change recovery not implemented. |
| 9 | Screen awareness (active app/window, capture, understand UI, errors, pages) | In development | Active app + window title every 2.5 s (local, free) passed to the model as context; screenshot on request; multi-monitor capture is primary-display only. No OCR, no change detection yet. |
| 10 | Efficient awareness (UIA, local OCR, change detection, dedupe, sensitive exclusions) | Not started | Today: local window info + screenshot only when asked. No continuous capture, so idle cost is zero. |
| 11 | Native control (apps, windows, clicks, typing, files, browser tabs, commands) | In development | Open apps/URLs/folders/files, find files, media/volume, type, click/scroll/keys in tasks. **1.4: list windows; switch to, minimize, maximize, restore, snap left/right, move to other monitor / monitor N, close (asks first)** via Win32 in the helper, each verified afterwards (tests: picking, placement, close approval). Not yet: file create/rename/organize, UI Automation, browser automation, approved terminal commands. |
| 12 | Verified execution | In development | Task loop checks each step on the next screenshot; window actions re-read the window list and report failure if nothing changed. Opened apps/files: not yet verified. |
| 13 | Conversational-first, tool selection not phrase matching | Implemented | Model chooses tools from a JSON tool list; only stop/goodbye phrases are matched locally (for speed and safety). |
| 14 | One continuous conversation with context | Implemented (partly) | History per session, active window added each turn; "move that to my other monitor" uses the window you were using. |
| 15 | Real-time voice: wake word, continuous, streaming, VAD, noise/echo, interruption, timeout, push-to-talk | In development | Continuous conversation with local VAD, echo cancellation, barge-in, 60 s idle timeout, push-to-talk shortcut. **Streaming real-time voice (server-side, no reinstall):** conversations now start on OpenAI realtime voice over a WebSocket (short-lived key from `/v1/live`, which paired computers may now call), 24 kHz audio both ways, semantic turn detection with low eagerness, interrupt any time, her PC tools as live functions (open apps/sites/folders/files, media, windows, look at screen, do_task, send to phone), approvals still asked for typing and closing windows. Falls back to the old transcribe → answer → speak loop for 10 min if it can't start. Untested on the real PC: latency, echo with speakers, tool reliability. **1.4: "Hey Alice" wake word** with Windows' built-in offline recognizer (System.Speech), decoy-word grammar, confidence ≥ 0.8, paused during conversations, tasks, privacy, pause and mute; restarts itself; conversation idles back to the wake word after 30 s. Accuracy and false-trigger rate unmeasured. |
| 16 | Natural interruption | Implemented | Talking over her stops speech within ~0.3 s and records the new instruction. Pending task actions aren't re-planned mid-step yet. |
| 17 | Standby / conversation / collaboration modes | Implemented | Standby (local wake word, nothing sent) → conversation (open mic) → back to standby after 30 s quiet; screen context while talking. |
| 18 | Ignore unrelated speech (calls, meetings, TV, own voice) | In development | Own voice filtered by echo cancellation + barge-in threshold; consequential actions always need approval. No call/meeting detection yet. |
| 19 | Task planning, verification, retries, cancel/pause/resume, history | In development | "Do it for me" loop: up to 30 steps, check-after-act, ask for approval, stop button / Esc Esc / Ctrl+Alt+X. No pause/resume or saved history yet. |
| 20 | Background tasks, queues, user input priority | Not started | Tasks currently use the real mouse/keyboard in the foreground. |
| 21 | Task notifications | Implemented (partly) | Orb tip + Windows notification when the panel is hidden; spoken result. iPhone notification needs push (not set up). |
| 22–23 | Proactive assistance and levels | Not started | |
| 24 | Cross-device: pairing, shared context, availability | Implemented (partly) | Pairing, throw with memory/context, return with the new turns written into phone memory. Shared task state and preferences: not yet. |
| 25 | Tony Stark handoff both ways, no big window, real transfer animation | Implemented (1.5: flick the orb down = to phone, up = to computer; only the device Alice is on answers "Hey Alice"; the PC orb stays visible, dimmed with a phone mark, while she's on the phone) | Phone flick → orb burst on PC (no window) → hands-free conversation. PC → phone: 📱 button, orb menu, or "go back to my phone"; phone flies the orb in from the top and resumes live conversation. Phone checks only while open, for 3 h after a throw. |
| 26 | Remote desktop tasks from the phone | Not started | |
| 27 | Premium visual identity (Alice's own, not a copy of JARVIS) | Implemented | Energy orb on phone, PC page and floating orb share one look and palette. |
| 28 | Visual performance | Implemented (partly) | Orb ~20 fps at rest, full speed only when active; hidden panel stops drawing; orb hidden in full-screen apps. Not measured on the PC yet. |
| 29–30 | Memory across devices and management | In development | Phone memory gets PC turns. PC-side memory controls: not yet. Passwords/tokens never stored (task prompt forbids typing them). |
| 31–32 | Hybrid routing and cost controls | Not started (server has daily request limits) | Idle cloud use is ~zero (nothing is sent until you talk or ask). Each task step is one AI request. No spending dashboard yet. |
| 33–34 | Development-agent and BeyondRep assistance (GitHub, builds, Claude/Codex) | Not started | |
| 35 | Separate permissions | In development | Mic mute, screen awareness, privacy, pause in the orb menu; consequential actions need approval; driving actions only during a task; files limited to the user folder; programs/scripts never opened by file. |
| 36 | Security (allow/block lists, audit log, injection resistance) | In development | Page origin locked; bridge validates sender; actions validated in the app; task prompt treats on-screen text as untrusted. No audit log or allow/block lists yet. |
| 37 | Emergency stop (shortcut, voice, menu, mobile) | Implemented (partly) | Ctrl+Alt+X, Esc Esc during tasks, bar Stop button, orb/tray menu, "stop everything"/"cancel that". Mobile stop: not yet. |
| 38 | Orb context menu | Implemented | Show conversation, pause/resume, mute mic, screen awareness, privacy, stop everything, send to phone, orb size/transparency/click-through/full-screen/pin/corner/hide, exit. Works without the AI. |
| 39–40 | Diagnostics and recovery | In development | Page reload on failure; tests below. No structured PC error log yet. |
| 41 | Real Windows testing | Blocked on Robert | Can't run Windows from the build environment. Checklist below. |
| 42 | 100+ real-AI conversation tests | Not started | |
| 43–44 | Performance measurements | Not started | Needs the PC. |

## Automated tests

- `desktop-app/test/actions.test.js`: program matching, user-folder limits, no programs/scripts by file, URL-only browser opens, driving actions only during tasks, key parsing.
- `desktop-app/test/placement.test.js`: corner above taskbar, edge snapping, per-monitor saved spot and unplug fallback, full-screen detection.
- `server/test/desktop.test.mjs`: pairing, desktop token limits, throw delivery to the right computer only, send-back to the right phone only.

## Real-PC checklist (for Robert, app 1.4)

1. Install `Alice-Setup.exe` (More info → Run anyway). Purple orb appears bottom-right; no big window except the first-run panel for pairing.
2. Drag the orb to another spot and another monitor; restart the PC: it comes back to the same spot.
3. Right-click the orb: every menu item works; Privacy turns it gray; Pause dims it.
4. Flick Alice from the phone: orb bursts, she says hello, and you can just talk (no clicks).
5. Talk over her while she speaks: she stops and listens.
6. Say "open Spotify", "what am I working on?", "play a song on YouTube" (task bar appears; Stop and Esc Esc stop it).
7. Press Ctrl+Alt+X during a task: everything stops.
8. Click 📱 Phone (or say "go back to my phone"): orb leaves; open Alice on the iPhone within a few seconds and she flies in.
9. Open a full-screen game or slideshow: the orb hides, and comes back after.
10. Say "Hey Alice" with nothing open: the orb says "Yes?" and she listens. Then: "move Chrome to my other monitor", "snap that left", "close Notepad" (asks first).

## Wake word options (for "Hey Alice" on the PC)

- Picovoice Porcupine: best quality, custom phrase, but needs a Picovoice account/key (free tier limits; commercial use is paid). Needs Robert's OK.
- openWakeWord / Vosk (open source): free, runs locally, needs a bundled model (~20–50 MB) and a small native/wasm runtime; accuracy lower.
- Chosen for 1.4: Windows' own System.Speech recognizer (free, offline, no account). If accuracy on Robert's PC is poor, next step is openWakeWord.

## Owner rules added Dec 18 evening

- Don't pile up files on the PC: one installer, same name, on the Desktop; the app updates itself.

- The orb must always be visible while Alice is running (it's how Robert knows she's available).
- Only the device Alice is on answers "Hey Alice": throw → computer; flick down / send back / talk on the phone → phone.

## 1.8 (owner reports)

- Opened apps/sites/folders/files flashed in the taskbar instead of coming forward: Alice now allows the launch to take focus, finds the new window (or the running app / browser) and brings it to the front by joining the foreground input. Compiled on the real PC; not yet watched on a real open.
- "She keeps turning off": no log existed, so the cause is unconfirmed. Likely contributors: self-update restarts (several releases in one evening; one confirmed at 10:24 PM) and conversations dropping to the wake word after 45 s. Updates now install only after 15 min away (or locked) and 20 min since the last conversation, with an "Updated to x" tip after; real-time conversations wait 2 min (3 min without wake word). New log at %APPDATA%\\Alice\\alice.log (events only, never speech or screen text), tray → Open Alice log.

## Email drafts (server side, no reinstall)

- "Write/draft an email" now opens a filled-in Gmail draft in the default browser (compose link: to/subject/body; addresses only ones the user gave; body capped at 5,000 characters) instead of showing the text in chat. Nothing is sent; sending only after a spoken "send it", via do_task pressing Send. Untested on the real PC; needs Gmail signed in in the default browser.

## 1.9: off means asleep; phone wakes her

- Tray/orb menu: "Turn Alice off (your phone can wake her)" hides the orb and panel, pauses mic and wake word, and keeps only the phone connection; a swipe up from the iPhone turns her back on and she flies in. "Quit completely" really exits (then the phone can't wake her). She starts asleep after a reboot if she was off. Doesn't work while the PC itself is asleep or off.
- The desktop page now carries a version and reloads itself when a newer one is live and she has been idle 10 min, so server-side changes arrive without restarts.
- Untested on the real PC: the phone wake-up path.

## 1.10: install programs, health check, cleanup

- find_program / install_program: Microsoft's winget catalog (search verified on the real PC); install only with confirmed:true after a spoken yes; silent, accepts the package's license as part of that yes; Windows' admin (UAC) prompt still needs the user's click and is never bypassed.
- pc_health (verified on the real PC, ~5 s, read only): uptime, memory, drives, heaviest apps, startup apps, temp size, recycle bin, pending restart.
- pc_cleanup: temp files older than a day (in-use files skipped) or empty Recycle Bin, only after a spoken yes. Not yet run on the real PC.

## 1.11: two-click computer setup

- iPhone Settings → Desktop Alice → Set up on a computer: one-time link (1 hour, single use, one live link per phone) → /pc/<code> page → installer served through Alice's server as Alice-Setup-<code>.exe → NSIS saves its own file name → on first start the app passes the code and the page claims a desktop token for that phone (no 6-digit code). Plugging the phone in can't trigger an install: Windows blocks USB AutoRun by design.
- SmartScreen "unknown publisher" warning remains until a code-signing certificate is bought (owner's decision; costs money).
- Server routes tested; the full download → install → self-pair path is untested on a real PC.

## Next batch

1. Measure wake word on the real PC; tune confidence.
2. ~~UI Automation~~ — 1.7: during do-it-for-me tasks Alice gets the named controls of the active window (buttons, menu items, links, tabs, list items, checkboxes, text boxes, dropdowns; password boxes skipped; 2.5 s budget) and can press one by number (invoke/toggle/select/expand, text boxes get focus, else click its clickable point). Compiled and listed controls on the real PC; pressing not yet exercised on a real task.
3. Panel: tasks list, usage/cost, memory review.
4. ~~Streaming replies and voice~~ — done (real-time voice, server side).
5. Background tasks that don't use the real mouse; audit log.
