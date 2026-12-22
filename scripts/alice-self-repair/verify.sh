#!/usr/bin/env bash
# The same checks as CI (ios-build.yml test job + server + desktop). Any failure stops the ship step.
set -euo pipefail
npx tsc --noEmit
G2_FIXTURES=test/fixtures npx tsx test/protocol.test.ts
npx tsx test/wiring.test.ts
npx tsx test/wakeWordCore.test.ts
npx tsx --test $(grep -m1 -- '- run: npx tsx --test' .github/workflows/ios-build.yml | sed 's/.*npx tsx --test //')
node --test test/ota.test.mjs
node scripts/secret-scan.mjs
node scripts/wiring-guard.mjs
node --test test/wiringGuard.test.mjs
node --test test/secretScan.test.mjs
node scripts/ota-native-guard.mjs
npx tsx test/stress.test.ts
G2_FIXTURES=test/fixtures TZ=America/New_York npx tsx test/core.test.ts
G2_FIXTURES=test/fixtures TZ=UTC npx tsx test/core.test.ts
node test/live/extract-tools.mjs
npm test --prefix server
npm test --prefix desktop-app
