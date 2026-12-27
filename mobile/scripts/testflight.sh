#!/bin/sh
# Builds the iOS app and uploads it to App Store Connect, from where TestFlight brings it to its
# testers. What follows `pnpm testflight` goes to both of Xcode's steps, such as the API key it signs
# in with.
set -eu
: "${APPLE_TEAM_ID:?}"

pnpm terminal
expo prebuild --platform ios --clean
xcodebuild archive -workspace ios/Hoot.xcworkspace -scheme Hoot -destination generic/platform=iOS \
  -archivePath ios/build/Hoot.xcarchive -allowProvisioningUpdates "$@" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID"
xcodebuild -exportArchive -archivePath ios/build/Hoot.xcarchive \
  -exportOptionsPlist testflight.plist -allowProvisioningUpdates "$@"
