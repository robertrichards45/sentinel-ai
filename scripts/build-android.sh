#!/usr/bin/env bash
# Run from the generated Android project. Retry only the observed dependency-resolution failure.
set -euo pipefail
if ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon > build.log 2>&1; then
  tail -n 15 build.log
elif grep -Fq 'org.gradle.toolchains.foojay-resolver-convention' build.log &&
     grep -Eq 'could not resolve plugin artifact|was not found in any of the following sources' build.log; then
  cp build.log build-first-attempt.log
  echo "::warning::Gradle toolchain plugin resolution failed; retrying once with refreshed dependencies."
  if ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --refresh-dependencies > build.log 2>&1; then
    tail -n 15 build.log
  else
    tail -n 100 build.log
    exit 1
  fi
else
  tail -n 100 build.log
  exit 1
fi
test -f app/build/outputs/apk/release/app-release.apk
ls -lh app/build/outputs/apk/release/
