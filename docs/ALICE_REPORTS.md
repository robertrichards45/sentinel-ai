# Alice problem reports — ledger

Handled by the Claude fix loop (docs/ALICE_FIX_LOOP.md). Newest first.

| Id | Date | Report (short) | Status | Commit |
| --- | --- | --- | --- | --- |
| RMY2EWLVP2KP | 2026-12-25 | Automatic diagnostics: answers failed (ai-error) 3 times today. Find the cause f | Fixed by Alice self-repair | run 51772675510 |
| RMY2EWLVP2KP | 2026-12-25 | Three reported answer failures | Fixed mixed request counts and missing HTTP statuses. Original cause unverified without events. | pending |
| RMXZ0XMFMHIC | 2026-12-22 | After ending a meeting, stuck on the meeting screen; can't get back to Alice | Fixed: the screen couldn't be minimized while minutes were being written (and stayed up if writing hung); now "Back to Alice" works at every stage, minutes keep writing and stay in Memory → Meetings. Needs a device test on iPhone | 662d12e |
| RMXZ0U0M1DOS | 2026-12-22 | Meeting mode should start silently, no spoken reply | Fixed: a successful meeting start sends no reply (live: session cut and mic handed to the recorder; typed/voice path: nothing spoken); tool description says to call it without speaking. Needs a device test | 662d12e |
| RMXWWFS21X0P | 2026-12-21 | Phone layout feels messy/cluttered (spacing, alignment, readability) | Needs Robert: which screen(s) — a screenshot or the screen name — and what feels messy; a visual redesign needs a device check, so nothing was guessed | — |
| RMXWTRBW1NR0 | 2026-12-21 | Cuts Robert off mid-sentence; can't change a repeating event series (sent to Manage calendar) | Fixed: waits up to 1.6 s after an unfinished sentence (OpenAI live path); calendar_update edits one date or the whole series, incl. weekday and cadence. Needs a device test on iPhone (EventKit series save) | dc7871e |
| (log) | 2026-12-21 | Windows desktop `/desktop/events` reconnect loop at the edge timeout | Fixed | c30b7a1 |
| (manual) | 2026-12-20 | Multi-day rifle-range events rejected as overlapping | Fixed | 4361bf0 |
