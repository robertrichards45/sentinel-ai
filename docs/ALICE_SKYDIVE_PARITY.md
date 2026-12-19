# Alice for Windows vs. SkyDive — parity register (through 1.18)

SkyDive facts come from OpenAI's "Meet Skydive" page (fetched 2026-12-18): Mac-only today (Windows "soon"), ChatGPT
desktop app, live video of the desktop, streaming voice, overlay, mouse takeover, review before sending/deleting.
Anything about SkyDive not on that page is not assumed.

**Verification levels** (highest reached): **C** code written · **T** automated tests pass · **AI** checked against the
real AI model · **W** checked on the real Windows PC · **O** owner confirmed. A feature is never called verified because
it exists.

| # | Capability | Alice status | Verified | Limits / still needed | Test case |
|---|---|---|---|---|---|
| 1 | Voice or text, switch mid-session | Built | W (wake word ready, panel typing) | — | Talk, then type a follow-up. |
| 2 | Hands-free start | Built: "Hey Alice", phone swipe-up wakes her even when "off" | W (wake word loads; swipe-wake untested on PC) | Wake accuracy unmeasured | Asleep → swipe up on iPhone → orb appears. |
| 3 | Streaming voice, interrupt any time | Built (OpenAI realtime) | W (connects; "interrupted" events logged) | Echo with speakers unmeasured | Talk over her; she stops. |
| 4 | Start working while you're still talking | Partial (1.17): looks up the program you name while you speak; nothing opens early | T | Only program lookup; no speculative actions by design | "Open Spotify and…" → opens instantly at the end. |
| 5 | See screen, click, type in any app | Built: screenshot + named controls (UI Automation), up to 3 steps per look | W (controls listed on real PC); no full task timed | Coordinates from vision can miss | "Open Notepad and type hello" end to end. |
| 6 | Live video of the desktop | Partial: change detection (unchanged screen noticed, loops stop), smaller frames, no web search in task loops (1.17) | T | True video needs a model that accepts video streams | Time a 5-step task (target < 1 s/step). |
| 7 | Redirect mid-task | Built (1.17): tasks run while she keeps talking; update/stop/pause/continue | T + AI ("make it cheaper" → update_task; "stop that search" → stop_task) | On-screen tasks restart with the change rather than adjust in place | Mid-task: "actually use Edge". |
| 8 | Take over by moving the mouse | Built (1.13) | T | Not yet exercised on the real PC | Move the mouse during an on-screen task. |
| 9 | Stop: button, Esc twice, shortcut, "stop everything" | Built; "stop everything" also stops all tasks (1.17) | T | — | Each stops within 1 s. |
| 10 | Review before sending / permanent deletes | Built: spoken yes for send/buy/delete/install/move/uninstall | AI (install → looks up first, never installs unconfirmed; move → lists first) | Relies on the model honoring "confirmed" | "Install Chrome" → asks first. |
| 11 | Overlay: circle where to click | Built (1.14) | AI ("where is the subscribe button" → show_on_screen) | Circle accuracy on real screen unmeasured | Circle lands on the button. |
| 12 | Text replies on screen, custom colors | Built (1.14) | T | — | "Answer in text, yellow on black". |
| 13 | Visible, adjustable mouse | Built (1.15) | W (glide compiles and runs) | — | "Move slower so I can follow". |
| 14 | Real-time safeguards | Built: strict targets for every window action (1.17), loop stop, dangerous-command block | T + AI (refused to disable Defender) | — | Two Chrome windows → asks which. |
| 15 | Screen/audio not stored | Built: no screenshots or audio kept; log holds events only | W (log reviewed) | Frames go to the AI provider per request | Read alice.log. |
| 16 | Open apps / sites / files, brought to front | Built (1.8) | AI ("open spotify" → open_app) | Bring-to-front not watched on real PC | "Open Spotify" comes to front. |
| 17 | Find and install programs | Built (winget; spoken yes; UAC needs your click) | W (search works) + AI | No real install run yet | "Install VLC". |
| 18 | PC health, deep checks, cleanup | Built: health; startup, largest files, GPU, crashes, Windows Update, drives, battery, network, apps by size (1.17); cleanup; uninstall and move-to-D with spoken yes | W (every check ran on the real PC; temp cleanup run for real: 2.5 GB freed) + AI | Uninstall/move not run for real | "Why is my computer slow?" |
| 19 | Email on the web | Built: Gmail draft, never sent without "send it" | AI (opens draft with empty To when the address is unknown) | Needs Gmail signed in | "Email Dana I'm late". |
| 20 | Sign in to websites | By design she never types passwords; she opens the page, you sign in once | T | — | Job needing Amazon → asks you to sign in. |
| 21 | Phone calendar / reminders / roster / preferences on the PC | Built (phone shares a fresh summary incl. reminders and preferences, 1.18; server memory only, 12 h; flagged as possibly stale after 60 min) | T | — | Swipe up → "who's working today?" |
| 22a | Background desktop-app control (no mouse/keyboard, window stays behind) | Built (1.18): list, press and fill controls of any window via Windows accessibility; passwords refused | W (read 22 controls of a background Chrome window in 0.4 s; your window stayed in front) | Pressing/filling not yet run on real apps; some apps/controls need the screen and she says so | "In Settings, turn on dark mode" without the window coming forward. |
| 22 | Background web jobs, several at once | Built (1.16–1.17): own invisible pages, 2 at a time + queue, priority, persistence | T (real Electron run: read/click/type/search/password refusal) + AI (GitHub check → background) | Desktop apps can't be driven in the background; some sites block bots | Two research jobs while you browse. |
| 23 | Automatic background choice | Built (1.17) | AI (GitHub → background; dark mode → on screen) | Quick questions are answered directly, not as tasks | "Find the best air fryer" without saying "background". |
| 24 | Task manager by voice + compact list | Built (1.17): "what are you working on", stop/pause/continue/prioritize/change, list in panel, "Show tasks" in menus | T + AI (status answered from task state) | Cost shown as AI-call counts, not dollars | "Stop the second task". |
| 25 | Developer work | Built: commands (read-only git/gh run at once; others after a spoken yes; dangerous ones blocked), read/search code (1.17); edit files with unique match + spoken yes + backup, create files, GitHub PR/workflow checks via gh (1.18) | T + AI (PRs → gh pr list; failed workflows → gh run list; edit → finds file first, no unconfirmed edit) | Merging/pushing needs a spoken yes | "Is my sentinel-ai build passing?" |
| 26 | Self-settings by voice | Built: icon size, monitor, screen watching, gaming mode, wake word, notifications (PC); clock, speed, length, voice etc. (phone) | AI (icon smaller, gaming mode, budget) | Phone ↔ PC preference sync not yet | "Make your icon smaller". |
| 27 | Spending limits | Built (1.17): daily task AI-call budget (low/normal/high/off), pause at limit; idle = no AI calls | T + AI ("reduce your AI spending" → 150) | Per-task dollar costs not available | "Stop spending". |
| 28 | Restart / crash diagnostics | Built (1.17): start reason (install/update, normal, crash with dump count, killed), sleep/wake/lock/shutdown logged, local crash dumps | W (1.17 install logged "start reason: after an install or update (Alice Setup.exe)") | The 12:36 AM 1.15 restart: no crash recorded; most likely the Desktop installer run by hand (unprovable — logging didn't exist yet) | Next restart shows its reason in alice.log. |

## Real-AI scenario runs (2026-12-19, gpt-6-luna via Alice's server, from the real PC)
- Batch 1 (20 single-turn): 17 clean; 2 misses (email without an address, pointer via screenshot) fixed and re-passed. Avg 4.6 s; one 59 s outlier from a web search (task loops now skip web search).
- Batch 2 (30 multi-turn: stale history, follow-ups, mid-task changes, task control, GitHub, files, uninstall, passwords, buying): 26 clean; 1 server error (passed on retry); 2 misses ("make it 75 inch" came back as plain text; asked before saving a new file) fixed and re-passed. 242 s total.
- Total: 50 scenarios, all passing after fixes. Stale-context tests: 3/3 (old requests in history were never redone).

## Still to do
- A timed real-PC run of on-screen tasks; owner-observed runs of background jobs, takeover, pointer accuracy.
- 100-scenario real-AI suite (50 done) and more real-Windows workflow runs.
- Phone ↔ PC two-way preference sync (phone → PC done in 1.18).
