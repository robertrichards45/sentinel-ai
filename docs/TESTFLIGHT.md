# Alice on TestFlight

GitHub's Mac runners sign Alice and upload it to App Store Connect, so no Mac is needed.
The upload is a job in `.github/workflows/ios-build.yml` called **testflight**.

## Setup (done Dec 17, 2026)

- Team `QMCG6Z35CN`, App Store Connect API key **Alice GitHub TestFlight** (Key ID `S4FZ34CLS7`, Admin),
  issuer `4f5694e8-4750-4aaf-a557-565e97c97900`. These IDs are in the workflow; they aren't secret.
- App record **Alice Sentinel AI** (Apple ID 6848663208), bundle ID `com.robert.sentinelai`.
- The only GitHub secret is `ASC_KEY_P8`: the whole `AuthKey_S4FZ34CLS7.p8` file, BEGIN/END lines included.
  Apple lets you download it once; if it's lost, revoke the key, make a new one and update the Key ID here.

To install: App Store Connect -> Alice Sentinel AI -> TestFlight -> Internal Testing -> add yourself, then install
**TestFlight** on the iPhone and accept the invite. Uninstall the Sideloadly copy first (same bundle ID).

## Every build after that

- By hand: Run workflow with **testflight** ticked.
- Automatically on every push to main (on by default since Dec 20, 2026). To pause: Settings -> Secrets and variables ->
  Actions -> **Variables** -> `TESTFLIGHT_ON_PUSH` = `false`. Each upload uses about 2x the Mac minutes of an unsigned build.

Build numbers are 100000 + the workflow run number, the same number as that run's unsigned IPA, so every upload is new.
Over-the-air updates keep working in the TestFlight app (same runtime version).

## External testers

Internal testers (up to 100 people on your App Store Connect team) get builds right away. For anyone else, add an
External group and a public link; Apple reviews the first build for external testing (usually about a day).
