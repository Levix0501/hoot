# Hoot Mobile

Hoot on a phone: the sessions of Hoot on a computer of the same network, or
through its relay. Pure native apps for iOS (SwiftUI) and Android (Jetpack
Compose), sharing a Rust core that speaks the protocol, pairs, keeps the
chat view state and projects what the screens show.

## Layout

- `core/` — the shared Rust crate `hoot_mobile_core` and its UniFFI contract.
- `ios/` — the SwiftUI app; `project.yml` is the XcodeGen source of the project.
- `android/` — the Gradle / Compose app.
- `scripts/` — generator scripts, core build scripts and the interop test.
- `assets/`, `testflight.plist` — app icons and the App Store Connect export options.

## Prerequisites

- Node 24 with the desktop's dependencies installed at the repository root
  (`pnpm install` in `hoot/`), for `jiti` and the interop harness.
- Rust stable with the iOS and Android targets:
  `rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-linux-android armv7-linux-androideabi x86_64-linux-android`
- Xcode and `xcodegen` for iOS.
- Android SDK 35, build tools 35 and an NDK (path from `ANDROID_NDK_HOME` or the
  newest under `ANDROID_SDK_ROOT/ndk`), JDK 17; `android/local.properties`
  pointing `sdk.dir` at the SDK.

## Translations and icons

The phone's texts come from the desktop's 12 language files and its icons
from Hugeicons; both are generated into the apps:

```sh
node_modules/.bin/jiti mobile/scripts/sync-i18n.ts
node_modules/.bin/jiti mobile/scripts/sync-icons.ts [path to @hugeicons/core-free-icons]
```

Pass `--check` to verify the generated files are up to date.

## Shared Rust core

```sh
cd mobile/core
cargo test
cargo clippy --all-targets -- -D warnings
```

The cross-language interop test runs the core against the desktop's real
`RemoteService`, `ChatViewHub` and relay over loopback TLS 1.3:

```sh
./mobile/scripts/test-interop.sh
```

## iOS

```sh
./mobile/scripts/build-ios-core.sh            # or --release
cd mobile/ios && xcodegen generate
xcodebuild test -project mobile/ios/Hoot.xcodeproj -scheme Hoot \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro'
```

`scripts/testflight.sh` archives a release build and uploads it to App Store
Connect (`APPLE_TEAM_ID` required).

## Android

```sh
./mobile/scripts/build-android-core.sh        # or --release
cd mobile/android
./gradlew testDebugUnitTest assembleDebug lintDebug
```

The build script copies the `.so` files into `app/src/main/jniLibs` and
generates the Kotlin bindings under `app/src/main/java/dev/hootcode/mobile/uniffi`.
