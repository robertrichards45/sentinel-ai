# Alice self-repair (fallback fixer)

Claude is Robert's default fixer (scheduled "Alice fix loop", every 3 hours). When Claude hasn't handled a report or
feature request within 6 hours (for example, out of usage), Alice's own workflow does:

1. `.github/workflows/alice-self-repair.yml` runs every 3 hours (or on demand: Actions → Alice self-repair → Run
   workflow, with an optional request).
2. It proves its identity to Alice's server with GitHub OIDC (no shared secret) and reads open reports
   (`GET /v1/owner/reports?minAgeHours=6`). Reports already in `docs/ALICE_REPORTS.md` are marked fixed by Claude.
3. The OpenAI Codex action works in a sandbox limited to this checkout with no network, following
   `.github/codex/prompts/alice-self-repair.md`.
4. A separate job applies the change (workflows and repair scripts can't be modified by the agent), runs the full
   test suite (`scripts/alice-self-repair/verify.sh`), and then:
   - all checks pass → commits to `main`, starts the iPhone build (OTA + TestFlight) and, if needed, the Windows
     build; Railway redeploys the server; the report is marked fixed and Alice announces it after the update;
   - checks fail → pushes `alice/self-repair-<run>` and opens a pull request; the report is marked "needs Robert".

Scope: the workflow token can only touch this repository. The agent can't edit workflows, repair scripts or
secrets, and never sees credentials (`docs/INTEGRATION_SECURITY.md`).

## One-time setup (Robert)

GitHub → robertrichards45/sentinel-ai → Settings → Secrets and variables → Actions → New repository secret:
`OPENAI_API_KEY` = an OpenAI API key (the same account Alice's server uses is fine; a separate key with a spending
limit is better). Without it the workflow stops with a clear message and nothing changes.

Railway: a volume is mounted at `/data` and `ALICE_DATA_DIR=/data`, so reports survive redeploys.
