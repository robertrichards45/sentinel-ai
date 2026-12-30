# Alice problem reports — ledger

Handled by the Claude fix loop (docs/ALICE_FIX_LOOP.md). Newest first.

| Id | Date | Report (short) | Status | Commit |
| --- | --- | --- | --- | --- |
| RMY2EWLVP2KP | 2026-12-25 | Automatic diagnostics: answers failed (ai-error) 3 times today | Fixed mixed request counts and missing HTTP statuses; hardened server budget/failover/SQLite WAL | feat/elite-alice-overhaul |
| RMXZ0XMFMHIC | 2026-12-22 | After ending a meeting, stuck on the meeting screen; can't get back to Alice | Fixed: "Back to Alice" works at every stage, minutes keep writing and stay in Memory -> Meetings. Needs iPhone device check | 662d12e |
| RMXZ0U0M1DOS | 2026-12-22 | Meeting mode should start silently, no spoken reply | Fixed: successful meeting start sends no spoken reply. Needs iPhone device check | 662d12e |
| RMXWWFS21X0P | 2026-12-21 | Phone layout feels messy/cluttered (spacing, alignment, readability) | Addressed in Home overhaul (calm top-4 quick actions with expand toggle, active-section-only mounting, lightweight Surface cards replacing 14 BlurViews). Needs iPhone visual confirmation | feat/elite-alice-overhaul |
| RMXWTRBW1NR0 | 2026-12-21 | Cuts Robert off mid-sentence; can't change a repeating event series | Fixed: waits up to 1.6 s after an unfinished sentence (OpenAI live path); calendar_update edits one date or whole series. Needs iPhone device check | dc7871e |
| (log) | 2026-12-21 | Windows desktop `/desktop/events` reconnect loop at the edge timeout | Fixed + added `bootEpoch` stale-cursor resync and SSE stream | c30b7a1 |
| (manual) | 2026-12-20 | Multi-day rifle-range events rejected as overlapping | Fixed | 4361bf0 |
