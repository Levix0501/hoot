#!/bin/sh
# Builds the shared Rust core for iOS (device and simulator) and generates
# the Swift bindings and the XCFramework the app links.
#
# Pass --release for an optimized build (used by testflight.sh).
set -eu
cd "$(dirname "$0")/.."
MOBILE="$(pwd)"
PROFILE=debug
CARGO_PROFILE_FLAG=""
if [ "${1:-}" = "--release" ]; then
  PROFILE=release
  CARGO_PROFILE_FLAG="--release"
fi

cd "$MOBILE/core"
TARGETS="aarch64-apple-ios aarch64-apple-ios-sim"
HAVE_X86_SIM=0
if rustup target list --installed 2>/dev/null | grep -qx 'x86_64-apple-ios'; then
  TARGETS="$TARGETS x86_64-apple-ios"
  HAVE_X86_SIM=1
fi

for target in $TARGETS; do
  echo "Building hoot_mobile_core for $target ($PROFILE)"
  cargo build $CARGO_PROFILE_FLAG --target "$target" --lib
done

mkdir -p "$MOBILE/ios/Hoot/Generated" "$MOBILE/ios/Frameworks/Headers"
DEVICE_LIB="$MOBILE/core/target/aarch64-apple-ios/$PROFILE/libhoot_mobile_core.a"
cargo run --quiet --bin uniffi-bindgen -- generate \
  --library "$DEVICE_LIB" --language swift --out-dir "$MOBILE/ios/Hoot/Generated"
cp "$MOBILE/ios/Hoot/Generated/HootMobileCoreFFI.h" "$MOBILE/ios/Frameworks/Headers/HootMobileCoreFFI.h"
cp "$MOBILE/ios/Hoot/Generated/HootMobileCoreFFI.modulemap" "$MOBILE/ios/Frameworks/Headers/module.modulemap"

SIM_LIB="$MOBILE/core/target/aarch64-apple-ios-sim/$PROFILE/libhoot_mobile_core.a"
if [ "$HAVE_X86_SIM" = 1 ]; then
  mkdir -p "$MOBILE/core/target/ios-sim-universal"
  SIM_LIB="$MOBILE/core/target/ios-sim-universal/libhoot_mobile_core.a"
  lipo -create \
    "$MOBILE/core/target/aarch64-apple-ios-sim/$PROFILE/libhoot_mobile_core.a" \
    "$MOBILE/core/target/x86_64-apple-ios/$PROFILE/libhoot_mobile_core.a" \
    -output "$SIM_LIB"
fi

XCFRAMEWORK="$MOBILE/ios/Frameworks/HootMobileCore.xcframework"
rm -rf "$XCFRAMEWORK"
xcodebuild -create-xcframework \
  -library "$DEVICE_LIB" -headers "$MOBILE/ios/Frameworks/Headers" \
  -library "$SIM_LIB" -headers "$MOBILE/ios/Frameworks/Headers" \
  -output "$XCFRAMEWORK" >/dev/null

if command -v xcodegen >/dev/null 2>&1 && [ -f "$MOBILE/ios/project.yml" ]; then
  (cd "$MOBILE/ios" && xcodegen generate --quiet)
fi
echo "Built $XCFRAMEWORK"
