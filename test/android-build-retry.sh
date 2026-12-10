#!/usr/bin/env bash
set -euo pipefail
script="$(cd "$(dirname "$0")/.." && pwd)/scripts/build-android.sh"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
cd "$temp"
mkdir -p app/build/outputs/apk/release
cat > gradlew <<'MOCK'
#!/usr/bin/env bash
set -eu
echo "$*" >> calls
n=$(wc -l < calls)
case "$CASE" in
 normal) touch app/build/outputs/apk/release/app-release.apk;;
 missing) if [ "$n" -eq 1 ]; then
 echo "Plugin org.gradle.toolchains.foojay-resolver-convention could not resolve plugin artifact"; exit 1
 fi
 case "$*" in *--refresh-dependencies*) touch app/build/outputs/apk/release/app-release.apk;; *) exit 2;; esac;;
 persistent) echo "Plugin org.gradle.toolchains.foojay-resolver-convention could not resolve plugin artifact"; exit 1;;
 compilation) echo "Kotlin compilation failed"; exit 1;;
 noapk) echo "Completed without APK";;
esac
MOCK
chmod +x gradlew
for case in normal missing persistent compilation noapk; do
 rm -f calls build.log build-first-attempt.log app/build/outputs/apk/release/app-release.apk
 if CASE="$case" bash "$script" > result.log 2>&1; then actual=ok; else actual=failed; fi
 case "$case" in normal) expected=ok; count=1;; missing) expected=ok; count=2;; persistent) expected=failed; count=2;; *) expected=failed; count=1;; esac
 test "$actual" = "$expected"
 test "$(wc -l < calls)" -eq "$count"
 if [ "$count" = 2 ]; then test -f build-first-attempt.log; fi
 echo "PASS Android recovery: $case"
done
