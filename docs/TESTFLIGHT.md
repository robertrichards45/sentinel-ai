# Alice on TestFlight

GitHub's Mac runners sign Alice and upload it to App Store Connect, so no Mac is needed.
The upload is a job in `.github/workflows/ios-build.yml` called **testflight**.

## One-time setup (about 30 minutes, all in a browser on Windows)

1. **Apple Developer Program** - https://developer.apple.com/programs/ ($99/year). Wait for the approval email.
2. **Team ID** - https://developer.apple.com/account -> Membership details -> *Team ID* (10 characters).
3. **App Store Connect API key** - https://appstoreconnect.apple.com -> Users and Access -> **Integrations** ->
   App Store Connect API -> **+**. Name it `GitHub`, access **Admin** (Admin is needed so Apple's automatic signing
   can create the certificate and profile). Download the `.p8` file (it can only be downloaded once) and note the
   **Key ID** and the **Issuer ID** at the top of the page.
4. **GitHub secrets** - github.com/robertrichards45/sentinel-ai -> Settings -> Secrets and variables -> **Actions** ->
   New repository secret, four times:
   - `APPLE_TEAM_ID` - the Team ID
   - `ASC_KEY_ID` - the Key ID
   - `ASC_ISSUER_ID` - the Issuer ID
   - `ASC_KEY_P8` - open the `.p8` in Notepad and paste all of it, including the BEGIN/END lines
5. **App record** - App Store Connect -> Apps -> **+ -> New App**: iOS, name **Alice** (if taken, try something like
   "Alice Glasses Assistant"; the name on the phone stays "Alice"), bundle ID **com.robert.sentinelai**
   (if it isn't in the list yet, do step 6 once first - it registers the bundle ID - then come back), SKU `alice`.
6. **First upload** - GitHub -> Actions -> **iOS build (unsigned IPA)** -> **Run workflow**, tick **testflight**.
   The run summary says "Uploaded Alice x.y.z (build) to TestFlight" when it worked.
7. **Install** - App Store Connect -> the app -> **TestFlight** -> Internal Testing -> add yourself. On the iPhone,
   install **TestFlight** from the App Store, accept the invite and install Alice. Apple takes 10-30 minutes to
   process each build. Uninstall the Sideloadly copy first (same bundle ID).

## Every build after that

- By hand: Run workflow with **testflight** ticked.
- Automatically on every push to main: Settings -> Secrets and variables -> Actions -> **Variables** ->
  `TESTFLIGHT_ON_PUSH` = `true`. Each upload uses about 2x the Mac minutes of an unsigned build.

Build numbers are 100000 + the workflow run number, the same number as that run's unsigned IPA, so every upload is new.
Over-the-air updates keep working in the TestFlight app (same runtime version).

## External testers

Internal testers (up to 100 people on your App Store Connect team) get builds right away. For anyone else, add an
External group and a public link; Apple reviews the first build for external testing (usually about a day).
