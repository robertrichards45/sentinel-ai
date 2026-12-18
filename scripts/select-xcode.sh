#!/usr/bin/env bash
# Picks Xcode 27.1+ on the Mac runner (iPhone Duo needs the iOS 27.1 SDK; older SDKs letterbox it).
set -euo pipefail
ls -d /Applications/Xcode*.app || true
X=$(ls -d /Applications/Xcode_27*.app /Applications/Xcode_28*.app 2>/dev/null | grep -v -i beta | sort -V | tail -n1 || true)
[ -z "$X" ] && X=$(ls -d /Applications/Xcode_27*.app /Applications/Xcode_28*.app 2>/dev/null | sort -V | tail -n1 || true)
if [ -z "$X" ] && xcodebuild -version | grep -q "Xcode 2[7-9]"; then X=$(xcode-select -p | sed 's#/Contents/Developer##'); fi
if [ -z "$X" ]; then echo "::error::No Xcode 27 on this runner"; exit 1; fi
sudo xcode-select -s "$X/Contents/Developer"
xcodebuild -version
xcodebuild -showsdks | grep -i iphoneos
xcodebuild -showsdks | grep -Eq "iphoneos27\.[1-9]|iphoneos2[8-9]" || { echo "::error::Need the iOS 27.1 SDK or newer for iPhone Duo"; exit 1; }
