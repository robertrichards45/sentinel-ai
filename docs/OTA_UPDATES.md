# Over-the-air updates for Alice

## What can and can't update over the air

Alice is sideloaded with a free Apple ID, so two limits come from Apple and no code can remove them:

- **The install itself expires every 7 days** and must be re-signed. Free Apple IDs also allow only 3 sideloaded apps at a time.
- **iOS will not let an app install a new .ipa of itself.** An `itms-services://` install link only works for apps signed with a paid developer or enterprise certificate, and signing in the cloud would mean giving a server your Apple ID password. Not done here.

What *can* change without plugging in the phone is everything in the JavaScript bundle: screens, Alice's behavior and prompts, bug fixes, images and fonts. That is most changes. Anything native (a new Expo/React Native package with iOS or Android code, a new permission or entitlement in `app.json`, the icon, an SDK upgrade) still needs a new IPA/APK.

## How it works

1. Every push to `main` runs the `ota` job in `ios-build.yml`. It exports the JS bundle for iOS and Android, writes a manifest for each platform (signed only when signing is on, see below) and uploads everything to a GitHub prerelease named `alice-ota-<run>` (draft first, published only once every file is uploaded).
2. The app (expo-updates, `checkAutomatically: NEVER`) asks `alice-server` at `/ota/manifest` at launch and when it comes to the foreground, at most every 6 hours, and never in Privacy or Isolated mode. Settings → App updates → Check for updates and "check for updates" by voice also look.
3. `alice-server` finds the newest `alice-ota-*` release for the phone's platform and runtime version, accepting only files whose download link is this repository's own release URL, and passes the manifest through unchanged. Everything travels over HTTPS and the phone checks every file's SHA-256 against the manifest.
4. The downloaded update starts the next time Alice launches, or right away from Settings → App updates → Restart Alice to finish the update. If an update crashes at launch, expo-updates falls back to the installed code.

## Runtime version and native changes

`app.json` has `"runtimeVersion": "2"`. Updates only go to installs with the same runtime version. `ota/native.json` records a fingerprint of everything native (native packages and versions, app config, `modules/`, `assets/`).

- The `ota` job and the PR validation run `node scripts/ota-native-guard.mjs`. If native inputs changed without a runtime bump, it fails and no update ships.
- After a native change run `node scripts/ota-native-guard.mjs --bump`, commit, let the IPA build, and install it once with Sideloadly. Updates then target the new runtime; older installs keep their current code.

## Update signing (currently off)

Signing is off, so updates publish on every merge without a secret. Updates still come only from this repository's GitHub releases over HTTPS. The trade-off: someone who took over the Alice server (or this GitHub repository) could send the phone any JavaScript.

To turn signing back on:

1. Make a key pair with `npx expo-updates codesigning:generate --key-output-directory keys --certificate-output-directory ota --certificate-validity-duration-years 10 --certificate-common-name "Alice OTA"` (this replaces `ota/certificate.pem`; never commit `keys/`).
2. Add the private key as the repository secret `ALICE_OTA_PRIVATE_KEY`.
3. In `app.json` add `"codeSigningCertificate": "./ota/certificate.pem"` and `"codeSigningMetadata": {"keyid": "main", "alg": "rsa-v1_5-sha256"}` to `updates`.
4. Run `node scripts/ota-native-guard.mjs --bump`, commit, and install the new IPA once. From then on the `ota` job signs every update, the server forwards the signature, and the phone refuses anything that doesn't verify. If the secret is missing while signing is on, the job skips with a warning.

## Refreshing the 7-day signature without the PC (optional)

SideStore re-signs sideloaded apps on the iPhone itself. After a one-time setup from the Windows PC (install SideStore and its pairing file), it refreshes Alice from the phone. Apps installed through SideStore get a different bundle ID than the Sideloadly install, so Alice's local data would start fresh once. SideStore counts toward the 3-app limit.

## One-time setup

1. Merge, let the IPA build, and install it once with Sideloadly. This build is the first to contain expo-updates for runtime 2, so it can't arrive over the air.
2. From then on, merges to `main` that don't touch native code reach the phone on their own.

To stop an update from spreading, delete its `alice-ota-<run>` release. Phones that already downloaded it keep it until the next update or a reinstall, so the usual fix is to push a corrected commit.
