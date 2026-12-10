#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
export GITHUB_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa GITHUB_RUN_NUMBER=123 GITHUB_REPOSITORY=example/alice GITHUB_REF=refs/heads/main
export MOCK_STATE="$tmp/state.json" MOCK_LOG="$tmp/log" MOCK_MAIN="$GITHUB_SHA"
mkdir bin
cat > bin/gh <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$MOCK_LOG"
case "$1 $2" in
 "api repos/example/alice/git/ref/heads/main") echo "$MOCK_MAIN";;
 "release view") cat "$MOCK_STATE";;
 "release create")
  jq -n --arg tag "$3" --arg sha "$GITHUB_SHA" --arg body "$(printf 'Version 0.25.0.\nSource commit: %s\nBuild run: %s' "$GITHUB_SHA" "$GITHUB_RUN_NUMBER")" '{tagName:$tag,targetCommitish:$sha,isDraft:true,body:$body,assets:[]}' > "$MOCK_STATE";;
 "release upload")
  jq --arg name "$4" '.assets += [{name:$name,state:"uploaded",size:1}]' "$MOCK_STATE" > "$MOCK_STATE.tmp";mv "$MOCK_STATE.tmp" "$MOCK_STATE";;
 "release edit")
  jq '.isDraft=false' "$MOCK_STATE" > "$MOCK_STATE.tmp";mv "$MOCK_STATE.tmp" "$MOCK_STATE";;
 *) echo "Unexpected command: $*" >&2;exit 1;;
esac
MOCK
chmod +x bin/gh
export PATH="$tmp/bin:$PATH"
for f in Alice.ipa Alice-0.25.0.ipa Alice.apk Alice-0.25.0.apk; do printf x > "$f"; done
publish(){ bash "$root/scripts/publish-native-release.sh" "$1" 0.25.0; }
publish ios
jq -e '.isDraft==false and (.assets|length)==2' "$MOCK_STATE" >/dev/null
publish android
jq -e '(.assets|length)==4' "$MOCK_STATE" >/dev/null
publish ios
publish android
jq -e '(.assets|length)==4' "$MOCK_STATE" >/dev/null
if grep -Eq 'release delete|--clobber' "$MOCK_LOG"; then echo 'Destructive release operation attempted';exit 1;fi
export MOCK_MAIN=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
if publish ios; then echo 'Stale main accepted';exit 1;fi
export MOCK_MAIN="$GITHUB_SHA"
jq '.body="mismatch"' "$MOCK_STATE" > "$MOCK_STATE.tmp";mv "$MOCK_STATE.tmp" "$MOCK_STATE"
if publish android;then echo 'Mismatched release accepted';exit 1;fi
echo 'Offline publication safeguards passed'
