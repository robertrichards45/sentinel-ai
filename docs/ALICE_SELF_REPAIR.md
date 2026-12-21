# Alice self-repair (fallback fixer)

Alice can route a report to `auto`, `codex` or `claude`. The repository-scoped fallback is the GitHub Actions Codex
workflow below. The historical Claude fix loop is not an authenticated in-app connection; a report explicitly routed
to Claude is left for an owner-configured Claude bridge and is never duplicated by Codex.

1. `.github/workflows/alice-self-repair.yml` runs every 3 hours (or on demand: Actions → Alice self-repair → Run
   workflow, with an optional request).
2. It proves its identity to Alice's server with GitHub OIDC (no shared secret) and reads eligible open reports
   (`GET /v1/owner/reports?minAgeHours=6`). Reports already in `docs/ALICE_REPORTS.md` are marked fixed by the
   existing ledger; reports explicitly routed to Claude are skipped.
3. The OpenAI Codex action works in a sandbox limited to this checkout with no network, following
   `.github/codex/prompts/alice-self-repair.md`.
4. A separate job applies the change (workflows and repair scripts can't be modified by the agent), runs the full
   test suite (`scripts/alice-self-repair/verify.sh`), and then:
   - all checks pass → commits to `main`, starts the iPhone build (OTA + TestFlight) and, if needed, the Windows
     build; Railway redeploys the server; the report is marked fixed and Alice announces it after the update;
   - checks fail → pushes `alice/self-repair-<run>` and opens a pull request; the report is marked "needs Robert".

Scope: the workflow token can only touch this repository. The agent can't edit workflows, repair scripts or
secrets, and never sees credentials (`docs/INTEGRATION_SECURITY.md`).

## Setup

Nothing to add in GitHub. The workflow asks Alice's server (with GitHub OIDC) for a 2-hour repair session and uses it
as its API key against `/v1/owner/openai/responses`, which forwards to OpenAI with the server's `OPENAI_API_KEY`.
The key stays on Railway; sessions are limited to 12 a day and 400 model calls each.

Railway: volume `alice-data` is mounted at `/data` and `ALICE_DATA_DIR=/data`, so reports survive redeploys.
