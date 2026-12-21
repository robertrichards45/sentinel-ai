# Manual TestFlight signing: Alice

**Current policy (2026-12-21).** Existing App Store Connect app ID `com.robert.sentinelai` and Apple team are unchanged. GitHub Actions signs using an existing owner-approved Apple Distribution identity and the matching, app-specific App Store provisioning profile. It never requests automatic provisioning or revokes Apple resources. Missing or mismatched credentials stop the signed job, not the installed app. Do not uninstall existing TestFlight apps.

## Secure one-time credential setup

In this repository's Settings > Secrets and variables > Actions, retain the existing `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, and `ASC_KEY_P8` settings (Alice has the established non-secret ID defaults). Add these three repository secrets from the owner's secure local signing backup:

- `IOS_DISTRIBUTION_P12_BASE64`: base64 of the existing Apple Distribution .p12 identity with its private key. Use the identity matching the app profile; a public .cer is insufficient.
- `IOS_DISTRIBUTION_P12_PASSWORD`: the .p12 password.
- `IOS_PROVISIONING_PROFILE_BASE64`: base64 of the regenerated App Store profile for this exact app, not another app's profile.

Never print or commit these values, extract them from another workflow's secret store, create a replacement certificate, or revoke certificates to address a mismatch. Use the existing local backup or an authorized signing administrator. Each profile is app-specific. Keep credentials only in GitHub's encrypted secrets and the owner's approved secure storage.

## Validation and upload

Run the TestFlight workflow using the established trigger. Alice's signed job requires the testflight input on manual dispatch; pushes to main retain its existing upload policy. PatrolAssist's existing explicit manual and integration validation triggers remain intact. The workflow validates the App Store profile, expiry, exact team/app, and certificate fingerprint, then uses a temporary keychain and explicit Release target signing, exports and verifies the signed IPA, and uploads to TestFlight. No App Store production release or external group distribution is performed. Apple processing and device installation are separate checks.

Local logic check: `python3 scripts/manual-testflight.py --self-test`.

If a signed run fails, inspect the exact diagnostic and resolve credentials or profile mismatch without changing Apple resources. Preserve existing installed apps and the working BeyondRep configuration.
