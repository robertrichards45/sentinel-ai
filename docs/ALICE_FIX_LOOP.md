# Alice fix loop (Claude)

Robert tells Alice "that didn't work" / "have Claude fix this". Alice's `report_problem` ability posts the report
to the server (`POST /v1/report`), which prints one log line:

    ALICE_REPORT {"id":"R…","at":"…","text":"…","area":"calendar|desktop|general","app":"<build sha>","device":"phone|desktop"}

Alice also files reports on her own: when a problem event in her automatic diagnostics repeats (3 times in a day on
one phone, or any fatal crash), the server files one `source: auto` report per problem per day
(`server/src/autoReports.mjs`); the matching `DIAG` log lines show the pattern.

A scheduled Claude task reads those lines from the Railway logs and ships fixes. `kind` is `problem` (from
`report_problem`) or `feature` (from `develop`, a new feature Robert asked for) — Claude builds features the same way.
Claude is the default fixer; anything still open after 6 hours is picked up by Alice's own workflow
(`docs/ALICE_SELF_REPAIR.md`). Always record handled ids in `docs/ALICE_REPORTS.md` so the two never collide.

## Each run

1. Read new reports: Railway project `alice` (40a6a696-8262-404b-8c43-26d01f3f006d), RailQL
   `logs{service=alice-server "ALICE_REPORT"}` over the last 24 hours (7 days if the ledger is older).
   Also look at `logs{service=alice-server level=error}` for crashes in the same window.
2. Skip any id already in `docs/ALICE_REPORTS.md`.
3. For each new report: reproduce in code, fix it, add a focused test. Follow AGENTS.md and
   `docs/CODEX_MASTER_CONTEXT.md` rules if present, `docs/INTEGRATION_SECURITY.md` (no credentials, connectors only), and the owner approval policy (only permanent actions ask;
   don't add prompts back).
4. Run the CI checks (see `.github/workflows/ios-build.yml` test job, `npm test --prefix server`,
   `npm test --prefix desktop-app`). All must pass.
5. Add a line to the newest entry of `RELEASES` in `src/whatsNew.ts` ("Fixed: …", plain words) so Alice tells
   Robert after the update arrives.
6. Record the report in `docs/ALICE_REPORTS.md` (id, date, status fixed / needs Robert / needs native build, commit).
7. Commit and push to `main` (OTA ships JS; server and desktop deploy on push). Never force-push; never touch
   other branches (Codex works on `alice/master-integration`).
8. If a fix needs a new native build, Robert's decision or a device test, mark it in the ledger and say so in the
   run summary instead of guessing.
