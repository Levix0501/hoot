#!/bin/sh
# Builds the native iOS app and uploads it to App Store Connect, from where
# TestFlight brings it to its testers. What follows `pnpm testflight` goes to
# both of Xcode's steps, such as the API key it signs in with.
set -eu
: "${APPLE_TEAM_ID:?}"
MOBILE="$(cd "$(dirname "$0")/.." && pwd)"
cd "$MOBILE"
./scripts/build-ios-core.sh --release
xcodebuild archive -project ios/Hoot.xcodeproj -scheme Hoot -destination generic/platform=iOS \
  -archivePath ios/build/Hoot.xcarchive -allowProvisioningUpdates "$@" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID"
xcodebuild -exportArchive -archivePath ios/build/Hoot.xcarchive \
  -exportOptionsPlist testflight.plist -allowProvisioningUpdates "$@"
