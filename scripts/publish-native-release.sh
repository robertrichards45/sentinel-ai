#!/usr/bin/env bash
set -euo pipefail
platform="${1:?platform required}"
version="${2:?version required}"
sha="${GITHUB_SHA:?source required}"
run="${GITHUB_RUN_NUMBER:?run required}"
repo="${GITHUB_REPOSITORY:?repository required}"
[[ "$sha" =~ ^[a-f0-9]{40}$ && "$run" =~ ^[1-9][0-9]*$ && "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Invalid release identity'; exit 1; }
[[ "${GITHUB_REF:-}" == refs/heads/main ]] || { echo 'Only main can publish'; exit 1; }
tag="alice-build-$run"
case "$platform" in
 ios) ext=ipa;;
 android) ext=apk;;
 *) echo 'Unsupported platform'; exit 1;;
esac
files=("Alice.$ext" "Alice-$version.$ext")
for file in "${files[@]}"; do [[ -s "$file" ]] || { echo "Missing $file"; exit 1; }; done
current_main(){
 [[ "$(gh api "repos/$repo/git/ref/heads/main" --jq .object.sha)" == "$sha" ]] || { echo 'Main advanced; refusing stale release'; exit 1; }
}
view(){ gh release view "$tag" --repo "$repo" --json tagName,targetCommitish,isDraft,body,assets; }
check_identity(){
 jq -e --arg tag "$tag" --arg sha "$sha" --arg run "$run" --arg v "$version" '
   .tagName==$tag and .targetCommitish==$sha and
   (.body|split("\n")|index("Source commit: "+$sha)!=null) and
   (.body|split("\n")|index("Build run: "+$run)!=null) and
   (.body|split("\n")|index("Version "+$v+".")!=null)
 ' <<<"$1" >/dev/null || { echo 'Release identity mismatch'; exit 1; }
}
has_asset(){
 jq -e --arg name "$2" '.assets|any(.name==$name and .state=="uploaded" and .size>0)' <<<"$1" >/dev/null
}
current_main
if ! state=$(view); then
 [[ "$platform" == ios ]] || { echo 'iOS release not available for this build'; exit 1; }
 notes=$(mktemp);trap 'rm -f "$notes"' EXIT
 printf 'Install the unsigned iOS IPA with Sideloadly.\nVersion %s.\nSource commit: %s\nBuild run: %s\n' "$version" "$sha" "$run" > "$notes"
 # Draft first: never replace or delete the previous public release.
 gh release create "$tag" --repo "$repo" --target "$sha" --title "Alice $version (build $run)" --notes-file "$notes" --draft
 state=$(view)
fi
check_identity "$state"
if [[ "$platform" == android && "$(jq -r .isDraft <<<"$state")" != false ]]; then echo 'iOS release is still a draft'; exit 1; fi
if [[ "$platform" == ios && "$(jq -r .isDraft <<<"$state")" == false ]]; then
 for file in "${files[@]}"; do has_asset "$state" "$file" || { echo 'Published iOS release incomplete; refusing overwrite'; exit 1; }; done
 echo 'This iOS build is already published'; exit 0
fi
for file in "${files[@]}"; do
 current_main
 if ! has_asset "$state" "$file"; then
  gh release upload "$tag" "$file" --repo "$repo"
 fi
done
state=$(view);check_identity "$state"
for file in "${files[@]}"; do has_asset "$state" "$file" || { echo "Upload not confirmed: $file"; exit 1; }; done
if [[ "$platform" == ios ]]; then
 current_main
 # Mark latest only after both assets are confirmed. The old release stays downloadable by its tag.
 gh release edit "$tag" --repo "$repo" --draft=false --latest
 state=$(view);check_identity "$state"
 [[ "$(jq -r .isDraft <<<"$state")" == false ]] || { echo 'Release publication not confirmed'; exit 1; }
fi
echo "Verified $platform assets for $tag"
