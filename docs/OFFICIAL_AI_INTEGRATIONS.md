# Alice official AI integrations

This is the implementation boundary for Alice's external AI connections. It deliberately uses provider APIs and owner-configured bridges; it does not automate consumer accounts, scrape browser sessions, or store credentials in Alice.

## Supported now

| Connection | Transport | Status |
| --- | --- | --- |
| OpenAI | Server-side official API and short-lived Realtime sessions | Supported when `OPENAI_API_KEY` is configured |
| Google Gemini | Server-side official API and Live sessions | Supported when `GEMINI_API_KEY` is configured |
| Anthropic | Server-side official Messages API | Supported when `ANTHROPIC_API_KEY` is configured |
| Ollama | Optional local HTTP API | Supported when explicitly enabled |
| Alice phone ↔ Alice server | HTTPS, per-install bearer token, server-side provider keys | Supported |
| Codex repair bridge | Repository-scoped GitHub Actions + OpenAI Codex action | Conditional; requires owner authorization/configuration |

The server dashboard is `GET /v1/integrations`. It returns configured providers, health state, the active/manual provider, bounded failover history, and the documented connection catalog. It never returns API keys, access tokens, prompt text, or conversation history. `POST /v1/integrations/select` changes the active provider for the current installation while the server process is running.

Failover occurs for rate limits, quota exhaustion, timeouts, connection failures, and provider 5xx responses. Authentication errors and invalid requests stay visible instead of being retried against another provider. A bounded cooldown prevents repeatedly selecting a provider that is currently failing. Active problem reports use a stable signature: duplicate open reports reuse the existing queue item, and a fixed item remains in history but no longer appears in the open queue.

AI response calls accept an `Idempotency-Key`. Alice generates one per logical phone request and reuses it across authentication retries; a completed response is replayed and a concurrent duplicate is rejected. This is an in-process continuity guard, not a distributed worker or a substitute for provider-side idempotency.

## Authorized bridges

MCP HTTP endpoints, signed webhooks, Siri Shortcuts/App Intents, and IFTTT may be used as owner-configured bridges. They are not auto-discovered or connected by Alice. An MCP connection must use the endpoint's advertised OAuth authorization metadata, PKCE for a public client, HTTPS, audience-bound short-lived tokens, and validated redirects. Tokens belong in the platform secret store, not in Alice logs, prompts, repository files, or conversation history.

## External limitations

Alice does not claim a direct Codex or ChatGPT consumer-account connection. The supported Codex repair path is the repository-scoped GitHub Actions bridge, which is visible as `not_authorized` until the owner enables it. Where an official API, MCP endpoint, or host connector is available, the owner must authorize that bridge explicitly. Unsupported account automation and session-cookie reuse are intentionally excluded. No new paid service is introduced by this implementation; provider spend remains controlled by the existing server keys, limits, and budget store.

References:

- [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-03-26/basic/authorization)
- [OpenAI API overview](https://platform.openai.com/overview)
