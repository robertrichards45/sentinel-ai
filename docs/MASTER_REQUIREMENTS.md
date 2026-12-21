# Alice — master requirements index

This index preserves the owner’s consolidated requirements without claiming implementation. Canonical detail remains in the Alice directives and repository docs.

## P0 — daily trust

- Natural, low-latency, interruptible voice with wake phrase and safe microphone behavior.
- Persistent desktop orb/tray presence with accurate state indicators and low idle resource use.
- Reliable screen awareness and verified authorized computer control.
- Durable task queue with background execution, checkpoints, cancellation and independent completion checks.
- Persistent personal memory with user control.
- Strict spending, privacy and permission controls.

## P1 — continuity and coordination

- Alice Throw between iPhone and Windows without losing context.
- Secure remote computer control and device pairing.
- Codex/Claude/Antigravity/GitHub coordination with duplicate-work prevention.
- Watchtower monitoring, bounded recovery, defect reporting and emergency stop.
- Cross-device notifications, notes, calendar and project context.

## P2 — expansion

- Executive-assistant workflows, document intelligence, research, roster management, wearables, smart glasses and business monitoring.
- Demonstration-based workflow learning, dry runs, rollback and portable knowledge export.

Every item must be classified as not started, in progress, implemented, automated-test passed, integration verified, physical-device required, fully verified, blocked or platform-unsupported.

## Official AI integration and failover (owner directive, 2026-12-21)

- **Implemented/tested:** official server-side provider routing for OpenAI, Gemini, Anthropic and optional Ollama; sanitized health/dashboard data; transient-failure classification and bounded failover; per-install manual provider selection; active-report deduplication.
- **Documented/owner-configured:** MCP HTTP OAuth, signed webhooks, Siri Shortcuts/App Intents and IFTTT bridges. These require an authorized endpoint/connector and are not auto-connected.
- **Platform limitation:** direct Codex or ChatGPT consumer-account automation is not claimed. Use an official API, MCP endpoint or host connector where available.
- **Still required:** deployed-service checks, credential rotation/revocation UI, durable provider-selection persistence across server restarts, end-to-end task transfer with provider-specific idempotency, and physical phone verification.

## Executive assistant requirements (recovered 2026-12-20, owner request)

Detail, evidence and status per item: `docs/EXEC_ASSISTANT_RECONCILIATION.md` (on `main`). Not optional and not complete without implementation evidence.

- **P0 Meeting assistant (EA-MTG-01..11):** consent, record, pause/resume/stop, indicator, interruption recovery, transcription, timestamped transcript, editable speaker labels, minutes with decisions/action items/deadlines, searchable history, export and sharing. `meetingMinutesCore.ts` alone does not establish completion.
- **P1 Visual roster and staffing (EA-ROS-01..07):** roster, personnel, schedule, leave, staffing and availability shown in the conversation; natural language, tables, date filters, person search, follow-ups, call/text, authorized edits; preserve recall roster, privacy and calendar integration.
- **P1 Dynamic visual responses (EA-VIS-01..03):** structured interactive visuals (rosters, calendars, schedules, minutes, assignments, documents, charts, dashboards) from real app data only; voice and typed requests through one intelligence layer, no memorized phrases.
- **P1 Executive assistant (EA-EXE-01..11):** meetings, rosters and night shifts, calendar intelligence, email, intelligent notes, document/OCR, photo-to-calendar, assignments, daily briefings, Life Command Center, searchable history.
