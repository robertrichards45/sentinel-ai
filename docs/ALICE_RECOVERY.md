# Alice recovery runbook

What to do when a release goes wrong. Three things ship from `main`: the Alice app's code (as an over-the-air update), the Alice server on Railway, and the installable app build. Each has its own way back.

## 1. A code update breaks Alice on the phone

Every merge to `main` publishes a code update as a GitHub prerelease named `alice-ota-<run>`. The server always offers the newest one for the phone's runtime.

What already protects the phone:
- **Crash on launch:** expo-updates goes back to the previous working code by itself if a new update crashes before Alice finishes starting. Settings then says the last code update failed to start.
- **Crash later on:** the crash guard (`src/crashGuard.tsx`) shows a recovery screen instead of closing. After three starts in a row that don't stay up for 30 seconds, the next start opens that screen first.

To roll back for everyone:
1. **Preferred:** revert the bad commit on `main` (a normal revert pull request, no force-push). The merge publishes a newer update with the old code, and phones pick it up at their next check.
2. **Faster stopgap:** in GitHub Releases, edit the bad `alice-ota-<run>` release and save it as a draft. The server ignores drafts, so within about two minutes (its release cache) it offers the previous update again. Phones that already downloaded the bad one keep it until a newer update arrives, so follow up with step 1.

On a phone that is stuck, the recovery screen's **Restart Alice** reloads the app, and **Copy diagnostic** gives a redacted report (build, runtime, update, last error) with no personal content.

## 2. A server change breaks the Alice server

Merges that touch `server/**` redeploy the `alice-server` service on Railway.

1. Check the deployment in the Railway project `alice`, service `alice-server`. A failed deploy leaves the previous one running.
2. To roll back a deploy that succeeded but misbehaves, redeploy the previous successful deployment from Railway's deployment list, then revert the bad commit on `main` so the next deploy doesn't bring it back.
3. Confirm with `GET /health`: it reports the source commit the server is running. Ask Alice "are you up to date" for the same comparison against `main`.

Changing Railway settings or rolling back the server needs Robert's yes.

## 3. A native build is bad

Native changes (new native modules, app.json native settings) need a new install, not an update. `scripts/ota-native-guard.mjs` blocks shipping them over the air until the runtime is raised.

1. Reinstall the previous `alice-build-<run>` IPA with Sideloadly. Data in the app stays unless Alice is deleted first.
2. Fix forward on `main`; the next build run publishes a new `alice-build-<run>`.

A reinstalled build only accepts code updates for its own runtime, but it does still take them: at its next check it downloads the newest published update for that runtime. If that update is the faulty one, hide it as in section 1 before reinstalling, or the older build will pick it up again.

## 4. After any incident

- Note what broke, which release (`alice-ota-<run>`, `alice-build-<run>` or server commit), how it was found and how it was fixed.
- Add a regression test for the failure before closing it out.
- Opt-in diagnostics now carry the build run, runtime and whether the phone runs built-in code or an update, so the server's `DIAG` log lines show which release produced a failure.
