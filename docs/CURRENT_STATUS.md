# Alice — current status

## Verified from the checkout

- Repository and branch are present locally: `robertrichards45/sentinel-ai`, `alice/master-integration`.
- Expo/React Native mobile structure, BLE protocol/decoder, voice, assistant/intents/actions, memory and PC-tool documentation are present.
- `docs/FEATURE_MATRIX.md` is the repository status authority; `docs/ALICE_DEVELOPMENT_HANDOFF.md` and `docs/ALICE_EXECUTION_ORDER.md` are handoff/execution references.

## Not established by this audit

- Full Windows desktop parity, persistent orb behavior, iPhone/TestFlight behavior, cross-device handoff, cloud task workers, agent coordination, business integrations and physical-device reliability were not independently re-verified here.
- Do not infer release readiness from branch names, prior agent reports or generated UI.

## AI integration update (2026-12-21)

- Server now exposes an authenticated `/v1/integrations` dashboard with configured-provider health, active/manual provider, bounded failover history and an official integration catalog. `/health` and `/v1/status` expose only sanitized provider state.
- OpenAI, Gemini, Anthropic and optional Ollama remain the supported API paths. MCP HTTP, signed webhooks, Siri/App Intents and IFTTT are documented as owner-configured bridges; no unsupported consumer-account automation is claimed.
- Failover covers quota/rate-limit, timeout, connection and provider-5xx failures. Authentication and invalid-request failures remain visible. Active problem reports deduplicate by signature; fixed reports remain in history and leave the open repair queue.
- AI responses now carry bounded idempotency keys: completed results replay and concurrent duplicate calls are rejected within the server process.
- Automated evidence after the change: server `59/59`, root TypeScript check passed, and the full mobile/root suite `114/114` passed on rerun. One earlier stress run exceeded the noise-gate timing threshold, then passed on rerun; treat the benchmark as host-load sensitive until repeated on the target device.
- Physical iPhone/phone-log verification and deployed-provider verification remain open. No raw Windows or phone log was deleted by this change.
- Codex repair status is now explicit: the repository-scoped GitHub Actions/Codex bridge appears as `not_authorized` unless the owner configures it; Alice does not claim a direct Codex consumer-account connection. Reports can carry `auto`, `codex` or `claude`, and the Codex workflow skips reports explicitly routed to Claude.
