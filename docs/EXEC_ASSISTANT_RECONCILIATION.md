# Executive assistant requirements — recovery and reconciliation

**Requested by:** Robert, 2026-12-20. **Audited by:** Claude against `main` at `c5501e3`, remote branches (104 heads,
compared with `main` through the GitHub API) and the local Codex branch `alice/master-integration` (`1b91085`, which
adds reliability hardening only). GitHub PR and issue lists could not be read from this session (GraphQL blocked);
branch comparison was used instead.

Status vocabulary (from `docs/MASTER_REQUIREMENTS.md`): not started · in progress · implemented · automated-test
passed · integration verified · physical-device required · fully verified · blocked · platform-unsupported.
"Code present" means a module exists; it does not mean the feature is reachable by Robert.

## P0 — Meeting assistant

| ID | Requirement | Evidence | Status |
| --- | --- | --- | --- |
| EA-MTG-01 | Consent confirmation before recording | `actions.ts` `take_notes` asks "Start meeting recording?" (kept under owner policy); `startNotes` reminds about consent | implemented · physical-device required |
| EA-MTG-02 | Record, stop | `meetingNotes.ts` start/stop with chunk rotation; glasses button + banner stop | implemented · physical-device required |
| EA-MTG-03 | Pause / resume | none | **not started** |
| EA-MTG-04 | Recording indicator | `ActivityBanner.tsx` "Taking notes · N min" | implemented · physical-device required |
| EA-MTG-05 | Interruption recovery (app killed / call / crash mid-meeting) | partial transcript kept on stop; no resume of an open meeting after relaunch | **partial** |
| EA-MTG-06 | Transcription | chunked online transcription | implemented · physical-device required |
| EA-MTG-07 | Timestamped transcript | transcript is one string; `TranscriptSegment` type exists only in `meetingMinutesCore.ts` (unused by the app) | **not started** (code present, unwired) |
| EA-MTG-08 | Editable speaker labels | type field only; no diarization, no UI | **not started** |
| EA-MTG-09 | Minutes: summary, decisions, action items, deadlines | free-text summary with "Decisions:" / "Action items:" sections; not structured, no deadlines field, not linked to assignments | **partial** |
| EA-MTG-10 | Searchable meeting history | list on Memory tab; `universalSearchCore.ts` has a `meeting` scope but is not used anywhere | **partial** (code present, unwired) |
| EA-MTG-11 | Export and sharing | `formatMeetingExport` (markdown/csv/text) exists but is not wired to any screen or ability | **not started** (code present, unwired) |

Branch `alice/batch24-meeting-reliability` (7 commits ahead of an old base) is superseded: its `meetingCore.ts`,
ordering and privacy guards are on `main`.

## P1 — Visual roster and staffing assistant

| ID | Requirement | Evidence | Status |
| --- | --- | --- | --- |
| EA-ROS-01 | Natural-language roster / who-is-working questions | `names_list`, `roster_list`, `whoIsWorkingBrief` | implemented |
| EA-ROS-02 | Show roster as a visual table in the conversation | chat renders text only (`Assist.tsx`); tables exist on Home cards (`RosterCard`, `NamesCard`) | **not started** |
| EA-ROS-03 | Date filtering, personnel search, follow-ups | date + label filters in `roster_list` / `names_list`; no person search across rosters | **partial** |
| EA-ROS-04 | Leave, staffing and availability | `personnelScheduleCore.ts` (leave, staffing minimums) is tested but **not used by the app** | **not started** (code present, unwired) |
| EA-ROS-05 | Call / text from roster results | `call` / `text` abilities by contact name; not linked to roster rows | **partial** |
| EA-ROS-06 | Authorized schedule modifications | `roster_add` only; edits/removal sent to the Home screen | **partial** |
| EA-ROS-07 | Preserve recall roster, privacy and calendar integration | `recallRoster.ts`, `RecallContacts.tsx`, calendar personnel conflict rules | implemented (must not regress) |

## P1 — Dynamic visual responses

| ID | Requirement | Evidence | Status |
| --- | --- | --- | --- |
| EA-VIS-01 | Structured visual responses in the conversation (tables, lists, schedules, charts) | text bubbles only | **not started** |
| EA-VIS-02 | Built from real app data, never invented | n/a until VIS-01; abilities already return real data as text | not started |
| EA-VIS-03 | Same intelligence for voice and typed requests, no memorized phrases | one tool layer (`live.ts` + `intents.ts` + `actions.ts`) serves voice and text | implemented |

## P1 — Executive assistant

| ID | Requirement | Evidence | Status |
| --- | --- | --- | --- |
| EA-EXE-01 | Meeting assistance | see EA-MTG | partial |
| EA-EXE-02 | Work rosters and night shifts | rosters, shift names lists, who-is-working; overnight shifts span midnight in calendar events | implemented · physical-device required |
| EA-EXE-03 | Calendar intelligence | agenda search, conflicts, multi-day, series move/cancel, repeats (Dec 20) | implemented · automated-test passed |
| EA-EXE-04 | Email assistance | `email_check/read/reply/send/archive` (Gmail); desktop Gmail drafts (branch `desktop-email` is behind main and appears superseded) | implemented · physical-device required |
| EA-EXE-05 | Intelligent notes | `note`, `person_note`, memory; no auto-organizing / linking | partial |
| EA-EXE-06 | Document and OCR intelligence | `scan_doc`, `read_this`, file reading in chat | implemented · physical-device required |
| EA-EXE-07 | Photo-to-calendar | `photo_file` → event/reminder/note with review | implemented · physical-device required |
| EA-EXE-08 | Assignment management | `assignment_create/list/update`, `AssignmentCard` | implemented |
| EA-EXE-09 | Daily briefings | `briefing`, `morningBriefing.ts`, `daily_recap` | implemented · physical-device required |
| EA-EXE-10 | Life Command Center | `commandCenter.ts`, `CommandCenterCard.tsx` | implemented |
| EA-EXE-11 | Searchable historical information | `recall`, memory topic/date search; `universalSearchCore.ts` unused | partial (code present, unwired) |

## Gaps added to the backlog (priority order)

1. **EA-MTG-03/07/09/11/10** — pause/resume; timestamped segments; structured minutes with action items and
   deadlines (optionally create assignments); export/share; meeting search by voice.
2. **EA-MTG-05/08** — reopen an interrupted meeting after relaunch; editable speaker labels.
3. **EA-VIS-01/02 + EA-ROS-02** — visual cards in the conversation from real data: roster/who's working, agenda,
   meeting minutes, assignments.
4. **EA-ROS-04/03/05/06** — wire `personnelScheduleCore` (leave, staffing, availability), person search, call/text
   from a roster row, edits by voice.
5. **EA-EXE-11** — wire `universalSearchCore` into one "search everything" ability.
6. **EA-EXE-05** — intelligent notes (auto-tag, link to people/projects).

## Implementation log

- 2026-12-20 (Claude): audit above.
- 2026-12-20 (Claude): gap 1 implemented — EA-MTG-03 pause/resume (voice + banner), EA-MTG-07 timestamped segments
  (`MeetingSegment`, pauses excluded), EA-MTG-09 structured minutes (JSON summary/decisions/action items with owner
  and deadline/open questions, text fallback), EA-MTG-11 export/share (markdown/text/csv with timestamped
  transcript), EA-MTG-10 voice search of meeting history, action items → assignments, EA-MTG-05 partial (a meeting
  left open by a crash is closed and labelled interrupted on next launch, transcript kept). Status: automated-test
  passed · physical-device required. Still open: EA-MTG-08 speaker labels; resuming recording after a crash.
- 2026-12-20 (Claude): EA-ROS-02/06 and EA-VIS-01 (roster) — `show_roster` opens a full-screen roster window from
  real data (work roster, lineup, regular crew, leave from the calendar) with day navigation, inline edit/add/remove
  and Alice's proposed changes shown for approval. Forms: `fill_form` fills real fillable PDFs and Word forms
  (content controls, "Label: ____" blanks, empty cells beside labels, "Label:" lines) with per-box checks, follow-up
  questions and a full preview to print/send/save to the PC. Flat/scanned PDFs are not filled in place yet.
  `make_file` takes page targets and can deliver to the PC and open it there. Status: automated-test passed ·
  physical-device required.
- 2026-12-21 (Antigravity — Batch 25 `861df75` & PR #1/#2 Reconciliation `dcf8463`):
  - **EA-VIS-01/02 (`ConversationalCard`)**: Added validated inline visual cards (`src/conversationalCardsCore.ts`,
    `src/screens/ConversationCard.tsx`) rendered directly inside `src/screens/Assist.tsx` (zero arbitrary HTML/JS),
    with interactive row filtering and safe Call/Text/Track/Export/Open Roster actions.
  - **EA-EXE-11 (`universalSearchCore.ts`)**: Wired into `src/universalSearch.ts` (`universal_search` tool) across
    meetings, assignments, and saved facts, emitting inline `search_results` cards.
  - **EA-ROS-04/05**: Wired `personnelScheduleCore.ts` staffing checks and per-row Call/Text actions into
    `emitRosterCard` (`src/commandCenterActions.ts`, `src/actions.ts`).
  - **EA-MTG-08 & Word Export**: Added `renameMeetingSpeaker`, `setMeetingParticipants` (`src/meetingNotes.ts`),
    `format: 'word'` export, and inline `meeting_minutes` cards (`src/meetingHistory.ts`).
  - **EA-EXE-10 (Life Command Center)**: Wired `command_center` tool (`src/commandCenterActions.ts`) showing
    deadlines, connected devices, and recent meetings inline.
  - **PR #1 & PR #2 Reconciliation (`dcf8463`)**: Integrated `server/src/gateway.mjs` (`/v1/diagnostics*` read-only
    gateway), `src/proactiveCore.ts`, and `src/deviceRouteCore.ts`; closed PR #1 and PR #2 as reconciled. Native
    targets from PR #2 (`modules/alice-native/`, `targets/widget/`, `patches/expo-speech-recognition`) remain
    deferred to the next Codex-signed native build to preserve `runtimeVersion: "3"` OTA compatibility.
