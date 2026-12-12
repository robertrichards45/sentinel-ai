# Alice V2.1 development checkpoint — 2026-12-07

This is a public-safe engineering checkpoint, not the complete owner directive. Keep the owner-provided 597-ID V2.1 register in an authorized private workspace; do not publish personal context or the complete private specification without approval.

## Alice 0.25.7

- Calendar lookup can return one event’s location, notes, recurrence and available attendee statuses when explicitly requested.
- Names-only lists support regular crews, date-specific shifts, RSVPs and other named groups. The existing structured roster remains available for dated roles and assignments.
- Build 150’s iPhone diary recorded roughly 3–8 seconds for several initial live connections and two server replies reporting cancellation after the response ended. Removed the serial health preflight and prepared the ticket alongside the audio session.
- Added short playback buffering, playback echo recognition and separate local timings for transcription and first reply audio. Medium semantic turn detection retains the completed-transcript gate.

## Alice 0.25.6

- Calendar queries can find events using surnames and other meaningful words, with explicit date ranges or a 120-day upcoming search. Results report actual event titles and start and end times.
- Voice and typed calendar changes review a single exact, writable event and recheck it before saving. Repeating events and all-day time changes use the native calendar editor. The month view includes search and event creation.
- Live voice captions appear near the Talk controls. New conversation archive entries carry a typed or spoken source, with unclassified older entries still available in All.
- The wake cue uses the selected natural voice with a short readiness deadline and a local voice fallback. The iPhone test of build 150 confirmed the approval sheet and wake cue before the voice change.

## Alice 0.25.5

- Expanded personal memory to 2,000 facts and 1,500 notes. The Memory tab can search the existing conversation archive by topic, exact date, or date range.
- Added an in-app approval sheet for model-proposed memory changes. Explicit typed and OpenAI live “remember” commands route directly to review.
- Work and event rosters use an on-device SQLite store. Add, edit and remove individual entries in Home → Plan. Alice can answer roster questions and propose additions for review.
- Physical iPhone testing is required for approval presentation and the native SQLite store.

## Alice 0.25.4

- The “Hey Alice” handoff plays a local readiness cue after voice setup. Live microphone frames stay out of the conversation while the cue plays.
- OpenAI live replies wait for final, non-noise transcriptions before responding or interrupting. Playback decodes in order. Gemini and glasses give users longer to finish speaking.
- Home includes a calendar browser with month navigation, native editing, and confirmed removal of individual occurrences. Explicit calendar queries support past and future date ranges across calendars available to iOS.
- Physical iPhone acceptance remains open for wake-cue playback, microphone and glasses routing, and native calendar editing and removal.

## Baseline

- Main baseline: da6203ecb845c49b9af51fecc09658a10793eba4.
- Isolated branch: alice-v2.1-development; code commit 1e9354bb19032da3be1fbb8cf13440691e46eeaa.
- Expo/React Native (Expo ~58.0.26) application; Node gateway in server/; package lock present.
- Existing branches include healthkit, server/gateway, upgrade/one-tap, live-test and codex/alice-repwright-integration. Reconcile changes before merging.
- Production hosting is linked to main; no production deployment, merge, secret or config change performed.
- Existing docs/FEATURE_MATRIX.md is historical, not proof of current device functionality.
- iOS build workflow triggers on main and can publish release artifacts; live test triggers on live-test. Neither was triggered by this development branch.

## Change and evidence

- src/offlineCore.ts: pick earliest future candidate for ambiguous 12-hour clock times including noon and midnight; reject out-of-range AM/PM hours.
- test/core.test.ts: 19 regression cases added.
- 19 isolated function cases passed in America/New_York and UTC (38 executions total), using Node 22 type stripping and a local copy of the replacement function. Full suite, app typecheck, lint, build, device tests and DST-edge testing not run; do not call the full requirement accepted.
- AL-01-01, AL-01-05, AL-01-06, AL-01-09, AL-36-07, AL-43-02, AL-43-07: partial progress only. No complete requirement acceptance claimed.
- No UI, data, native modules, server configuration or provider charges intentionally changed.

## Blockers and continuation

- Repository is public; full owner directive should remain private unless publication is explicitly approved.
- Local execution could not clone GitHub due to network resolution restriction. Connector reads/writes succeeded; local tests were limited to isolated code.
- No physical iPhone or glasses test, staging service, or full baseline suite available in this session.
- Next: reconcile branch differences and actual application source with all stable V2.1 IDs; run offline core and full typecheck/automated tests in a safe environment without releasing or invoking paid provider tests; audit action confirmation and integration reliability; then continue highest-priority unblocked items.
- Recovery: original main baseline unchanged; do not force-push or deploy without approval.

## Batch 9 implementation checkpoint
- Added read-only planning and review roles plus a single-model Council perspective review. No multi-agent orchestration or background delegation; advisory actions blocked. General assistant retains existing tools and local commands. Council routes to configured research tier; planning and review use fast tier unless deployment configuration overrides the tiers.
- Public reader validates DNS answers and pins the selected address at the socket lookup; validates redirects and bounds time, bytes and media types. External Watchtower adds manual public HTTPS readable-text baseline comparisons, local hashes and unreviewed observations. No automatic background polling, authenticated pages or semantic claim of change relevance.
- Added authenticated per-install usage snapshot and estimated successful response costs with unknown-price counts. The counters remain process-local and reset at UTC midnight/redeploy. No durable dollar caps or full direct-live usage measurement.
- Physical iPhone/voice/hardware acceptance, real-media fixtures, deployed live source reads, full agent orchestration and scheduled monitoring remain outstanding. Verify current branch CI and merge metadata before marking acceptance.

## Batch 10 checkpoint
- Public Watchtower checks optionally run every 6, 12 or 24 hours while the app is foregrounded; per-page last-attempt persistence, failure status and existing baseline retention. No closed-app polling.
- Automatic learning and proactive review default off independently of manual memory. New opt-in learning is limited to subsequent user turns, bounded context and conservative sensitive-term filtering (not complete sensitive-data classification). Proactive review explicitly discloses broader data scope.
- Diagnostic upload defaults off, and both client and gateway allowlist event categories and numeric/boolean fields. Raw local diary remains available for explicit sharing; previous server logs are not removed by this update.

## Batch 11 checkpoint
- Optional single-server persistent counter store, atomic multi-bucket admission, research quota and operator paid-request brake; no production volume/config change or hard dollar cap. Direct live sessions remain outside gateway usage accounting.
- Explicit local knowledge graph extends existing people records with editable names/groups/notes and directional links by stable IDs. Deleting a person removes incoming links. Limits reject additions rather than silently evict old people/notes. No inferred relationships or remote graph synchronization.

## Batch 12 checkpoint
- Watchtower literal phrase-count criteria, case and whitespace normalization, per-criterion baseline, latest bounded matching excerpt, and preserved existing unreviewed count. No semantic relevance or full-page coverage claimed.
- Optional foreground Council card with separate planning and review requests, then synthesis (three requests maximum, gateway failover may add provider attempts). Explicit per-run approval, isolated question context, capped specialist outputs, cancellation between calls, partial results on failure, per-response provider/model/cost disclosure, no tools/voice or memory writes. Uses configured routes; distinct providers and autonomous agents are not required or claimed. No real provider calls in the regression suite.

## Batch 13 checkpoint
- Explicit HTTPS gateway origin save/approval, separate secure installation credentials per origin, coalesced registration and bounded same-origin authentication retry; reject unapproved live WebSocket destinations. Settings changes publish immediately before serialized persistence; cancel stale gateway, live voice and health requests on privacy/origin changes. Existing default-server installation ID can be reused, but old unscoped tokens are not transmitted. Custom path-based gateway addresses now require adjustment to an HTTPS origin. Native redirect behavior and real Keychain/network lifecycle remain unverified.
- AI-proposed event/reminder/navigation and memory/undo operations require expiring foreground native approval, independent of legacy hands-free local preferences. Direct parsed local requests keep existing behavior. Corrected contradictory automatic event/memory prompt instructions; non-live action replies report actual tool results instead of preliminary model success claims. Some other tool families still need separate authorization and lifecycle review. No protected companion APIs added or accessed.

## Batch 14 checkpoint
- Local Life Command Center combines saved assignment priorities, due dates, follow-ups, blockers and local/public-page alert counts. Missing sources are identified, not represented as zero. Read aloud uses local voice; exact typed review command bypasses AI. Calendar stays in existing Today card; no connected inbox or live-source refresh is implied.
- Explicit assignment areas, editable dependency IDs and stale editor protection. Manual dashboard focus filters priority display for 1/4/8 hours without hiding global overdue/alert counts. It is not an activity detector, workspace boundary, driving/sleep mode or grant of permissions. Physical UI verification remains outstanding.

## Batch 15 checkpoint
- Opt-in local civil-time quiet hours and 1/4/8-hour snooze for automatic spoken heads-ups/catch-ups. Rechecks after delay; reconnect work invalidated when link changes. Unsolicited speech uses local voice. Daily review notifications whose configured time falls in quiet hours are unscheduled; timers and alarms are not managed by quiet hours. Real native delivery, platform Focus and interruption behavior remain unverified.

- Evening recap is now local, bounded and source-aware; optional recap notifications are generic and no longer automatically read private daily content aloud when tapped. Explicit read control remains, as does the recap deep link. Recap schedule reconciliation preserves unrelated notifications, retries on foreground and suppresses configured times during quiet hours. No claim that calendar entries occurred. Native UI and notification behavior not tested on hardware.

## Batch 16 checkpoint
- Explicit isolated single-turn online conversation, distinct from Privacy mode and dashboard focus. Current text/audio only, no saved memory/history/vocabulary, attachments, tools or live session. No personal conversation persistence. Scope transition invalidates pending requests and voice/attachment paths; learning/proactive review/automatic personal announcements paused. Existing personal records and other screens retained. This is not an organizational security boundary, account isolation, encrypted work profile, or promise of provider non-retention. Native lifecycle and real provider behavior require verification.

- Gateway isolated route additionally strips client system/history/provider overrides, rejects image/file input, and uses the fast non-search route. Personal background gateway requests paused while isolated; current meeting must be stopped before entering. These are conversation-level safeguards, not tenant authentication.

## Batch 17 checkpoint
- Reverified current BeyondRep version-1 file and native route contract. Added minimized import preview/confirmation, serialized local import/clear, older/same-time conflicting export and future-clock protection, saved-state recheck before replacement, explicit local-copy deletion, and 7-workout-day activity metrics ending at export time. Local display cutoff configurable independently of BeyondRep; not synchronized. No source-side writes, credentials, live authenticated feed or protected companion records. Native document picker and storage failure/device lifecycle remain unverified.

- Extracted an injected, serialized training import service for regression testing. Tests exercise preview/no write, minimized payload, duplicate suppression, interleaving previews, corrupt and JSON-null preservation, scope changes during reads and write failure without success events. Native adapter uses existing filesystem write API; atomic disk replacement or crash recovery is not asserted.

## Batch 18 checkpoint
- Read-only upcoming workout calendar candidate preview from imported BeyondRep plan, including local cutoff mapping, explicit duration/time and destination calendar, one confirmed event at a time. Revalidates source, scope, preview age, writable calendar and conflicts before dispatch; shares Alice's calendar write queue. No changes to BeyondRep, no AI calls, no automatic alarms. External calendar clients may still change data between check and write. Native calendar permission and actual event creation require device testing.

- Android build recovery: the previous build failed resolving the published Foojay toolchain resolver 1.0.0. Preserve the first log and retry exactly once with Gradle dependency refresh for that specific error. Other failures stop immediately; missing APK fails the job. Failure logs retained seven days. Mock shell regression covers normal build, recovery, persistent failure, compilation error and missing artifact. This is a retry/diagnostics improvement, not proof the remote dependency issue is resolved. A successful native APK build is still required.

## Batch 19 checkpoint
- Workout calendar previews are immutable, issued by the current service and consumed on first confirmation attempt. Concurrent/replayed confirmations and copied previews are rejected; any failed confirmation requires a fresh preview. Recheck context and expiry after the native calendar lookup immediately before dispatch. UI discards the consumed approval before saving. Added mocked regressions for replay, unissued approvals and late context/expiry changes. Native OS commit cannot be cancelled after dispatch; physical device verification and branch CI still required.

## Batch 20 checkpoint
- Gmail send/reply/archive approvals expire after 60 seconds and become invalid on backgrounding, account changes, privacy/isolated scope changes or stale assistant context. Guard is rechecked after credential lookup immediately before the HTTP request. Cached email selections clear on scope/privacy transitions; stale read results are rejected. Added pure policy regressions. An already dispatched mail request cannot be undone by this safeguard; native OAuth, permissions, actual Gmail delivery and CI remain to be verified. No live Gmail or AI provider requests used.

## Batch 21 checkpoint
- Home Assistant, IFTTT and custom webhook approvals now bind to the initiating assistant request and context revision before target resolution. Any settings update, credential edit or background transition invalidates approvals and aborts tracked in-flight requests. Isolated conversation and privacy mode block dispatch; secret writes in progress block new approvals. Recheck immediately before HTTP dispatch. A Home Assistant HTTP success without a meaningful response is no longer described as a confirmed device change. Added pure context and approval tests. Aborting an already dispatched request cannot undo external side effects; physical/native and live integration verification remain outstanding. No live connection or paid AI calls made in development.

## Batch 22 checkpoint
- Model-proposed calendar, reminder, navigation and memory approvals retain a guard checked at final dispatch; foreground interruption, privacy/scope transition, stale request or expiry invalidate the original approval. Legacy explicitly parsed local command preferences retained. Undo binds to the exact item shown, refusing if the latest item changed. Queued fact/note/forget and person-note writes recheck their approval after queue/read waits. Calendar conflict validation fails closed on malformed ranges in both normal and training scheduling; reminder writes require a writable list. Added pure regression cases. Native dispatch cannot be recalled after it starts; actual phone behavior remains unverified. No live AI provider requests or device writes performed in development.

## Batch 23 checkpoint
- Siri Shortcut execution requires a unique exact configured name and uses the existing native approval guard for conversational proposals; fuzzy helper remains for legacy suggestions/tests only. Opening Shortcuts is not proof it finished. Reminder lists resolve exact names or unique canonical aliases, reject ambiguous/read-only targets, review selected name/items, and revalidate the native target and approval before writes. Check-off requires one exact open item and rechecks identity before updating. Multi-item additions report confirmed partial progress rather than claiming full success. New tests cover resolution. Native APIs, synchronization and actual Shortcut results require physical-device validation. No external integrations or paid AI calls performed.

## Batch 24 checkpoint
- Meeting note lifecycle now serializes recorder rotation and stop, blocks new sessions while finalizing, checks startup cancellation and privacy/scope/server changes, and orders transcripts by capture sequence with explicit missing-segment markers. Strict saved-history reads and serialized snapshot writes protect against corrupt-file overwrite and competing saves. Model-proposed recording requires foreground consent review; direct commands retain existing flow with explicit online-transcription notice. Partial summaries are labeled and deleted records cannot receive late summary results. Automatic duplicate copy into general personal notes removed; meeting remains on Memory tab. Raw audio retention/recovery, microphone behavior on hardware, actual provider transcription and complete long-meeting summaries remain unverified or outstanding. No live recording or paid AI calls performed.

## Batch 25 checkpoint
- Owner reported Alice answers update questions from an old build. Root cause: static December 6 release list and reused 0.24.2/build 55. Added live public release and main metadata checks with platform asset verification, exact embedded build source/run, honest unknown/offline results, local command routing, voice tool instruction, bundled changelog 0.25.0, and workflow source/build stamping. Published releases identify exact source commit; native build numbers advance per workflow run. Native CI/distribution still must complete; installed older binaries cannot receive these code changes without installation. Existing live-build workflow invokes real provider tests; offline PR validation does not. No live AI requests initiated manually in this batch.

## Batch 26 checkpoint
- Native publication now stages unique build-tagged drafts, confirms source/run/version and uploaded assets, checks current main before publication, and retains the previous release rather than deleting it before upload. Android assets attach only to the matching published iOS build. Stable `/releases/latest/download/Alice.ipa` and APK URLs remain; app queries the actual latest-release endpoint. Older Batch 25 binaries that check the legacy tag need the updated build to see new versioned releases. Existing development validation stays mandatory; live provider tests now require explicit manual opt-in (may cost credits). Native publication and installed-device behavior still need verification. No paid provider requests initiated manually in this batch.

## Batch 27 checkpoint
- Verified Batch 25 native release workflow completed successfully and Batch 26 offline validation passed; merged Batch 26 into main. Added Settings App updates panel showing actual installed native version/build/source, manual zero-AI-credit check, result timestamp, installed changes and official release page. Removed stale hard-coded Settings version 0.10.0. Installation announcements now track build identity and persist pending messages; same marketing-version rebuilds no longer repeat an old changelog. Update requests abort on privacy/context changes, with stale responses discarded. Added pure regression tests. Actual UI and new native publication remain device/build validation tasks. No live provider tests manually invoked.

## Batch 28 checkpoint
- Batch 27 offline validation passed and merged. Batch 26 native workflow completed (iOS and Android publication, provider live test skipped). Contacts now resolve unambiguous exact name/nickname or unique fallback, reject malformed and ambiguous phone numbers, review exact destination before model-proposed calls/texts and recheck before dispatch. Timer/alarm actions review exact duration/time, reject past explicit dates instead of rolling them forward, and tag new notifications by type. Cancellation selects one target by default or explicitly requested bulk scope, excludes recap/watch notifications, checks target again and reports partial progress. Legacy untyped alarms require explicit all-scope cancellation; direct emergency flow otherwise unchanged. Foreground timer speech uses local voice. Added offline regression tests; real contact permissions, native dialer/SMS, notification delivery and actual phone audio remain unverified. No paid provider requests initiated.


## Batch 29 checkpoint
- Prevent silent loss of saved notes at the 500-note limit; accept image-only notes but reject empty notes. Generate collision-resistant fact and note identities with a deterministic collision fallback. Reject duplicate stored identities and malformed optional metadata while preserving unreadable files.
- Watchtower uses the same name normalization for saved rules and new drafts, including legacy whitespace and titles shortened at the length limit. An identical draft reuses the existing rule, and conflicting settings are rejected. Duplicate normalized stored names fail closed. Added eleven offline regression checks across memory and Watchtower. CI and native device verification are separate gates. No live provider calls were made.

## Follow-up to the Home and conversation redesigns

- Home now opens to Today with a compact Talk action, upcoming calendar entries and four labeled shortcuts. Sticky Home sections group assignments under Plan, Watchtower and Council under Tools, and hardware controls under Devices. Switching sections preserves in-progress work within Home. Watchtower review notifications open Tools directly.
- Up next uses the current Expo Calendar API. Rows show wrapping titles and locations and an explicit per-event Ask Alice button. Loading, missing permission and read failures have distinct states. The bundled What’s New entry describes the screen changes. Verify touch targets, text scaling, notification routing and the folded and unfolded layouts on a physical device.

## Home and Talk polish, wake-word recovery and photo review

- Home and Talk share a quieter background, layered feature panels and lavender primary controls. Talk shows when a conversation has ended or the microphone is fully paused.
- “Stop listening” closes the active conversation while leaving the configured wake word available. “Go to sleep” and explicit microphone-pause commands keep the wake microphone off until manual wake. Native microphone and background handoff still need device verification.
- Talk accepts up to four selected JPEG photos in one review, within an 8 MB encoded budget. Analysis runs only when requested. The screen asks what to do or offers a calendar event, reminder or note for explicit review through the existing approval checks. Photo review requires the updated gateway. Provider calls are mocked in automated tests.

## Violet orb and folding layouts

- One Skia material draws the violet sphere and halo. Listening, thinking, and speaking use distinct lighting and an orbit accent. Reduced Motion freezes the presentation, and the small Home orb stays still. Rendered all four states with CanvasKit.
- Unfolded panes account for both side insets, rail width, divider, and font scale. Tight or large-text configurations keep a single content pane. The cover clock, transcript, and camera scroll above a fixed dock. Added offline layout tests for asymmetric Duo insets, large text, and the camera view. Physical fold and unfold testing remains open.
