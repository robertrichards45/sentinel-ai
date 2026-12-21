# Alice problem reports — ledger

Handled by the Claude fix loop (docs/ALICE_FIX_LOOP.md). Newest first.

| Id | Date | Report (short) | Status | Commit |
| --- | --- | --- | --- | --- |
| RMXWWFS21X0P | 2026-12-21 | Phone layout feels messy/cluttered (spacing, alignment, readability) | Needs Robert: which screen(s) — a screenshot or the screen name — and what feels messy; a visual redesign needs a device check, so nothing was guessed | — |
| RMXWTRBW1NR0 | 2026-12-21 | Cuts Robert off mid-sentence; can't change a repeating event series (sent to Manage calendar) | Fixed: waits up to 1.6 s after an unfinished sentence (OpenAI live path); calendar_update edits one date or the whole series, incl. weekday and cadence. Needs a device test on iPhone (EventKit series save) | (this commit) |
| (log) | 2026-12-21 | Windows desktop `/desktop/events` reconnect loop at the edge timeout | Fixed | c30b7a1 |
| (manual) | 2026-12-20 | Multi-day rifle-range events rejected as overlapping | Fixed | 4361bf0 |
