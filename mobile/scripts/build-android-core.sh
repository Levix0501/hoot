#!/bin/sh
# Builds the shared Rust core for Android (arm64-v8a, armeabi-v7a, x86_64)
# with 16 KB page alignment, copies the libraries into jniLibs, and
# generates the Kotlin bindings.
#
# Pass --release for an optimized build; debug is the default.
set -eu
cd "$(dirname "$0")/.."
MOBILE="$(pwd)"
PROFILE=debug
CARGO_PROFILE_FLAG=""
if [ "${1:-}" = "--release" ]; then
  PROFILE=release
  CARGO_PROFILE_FLAG="--release"
fi

NDK="${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}"
if [ -z "$NDK" ]; then
  SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
  if [ ! -d "$SDK/ndk" ]; then
    SDK="$HOME/Android/Sdk"
  fi
  NDK="$(ls -d "$SDK"/ndk/* 2>/dev/null | sort -V | tail -1 || true)"
fi
if [ -z "$NDK" ] || [ ! -d "$NDK" ]; then
  echo "Android NDK not found: set ANDROID_NDK_HOME" >&2
  exit 1
fi

HOST_TAG="darwin-x86_64"
case "$(uname -s)" in
  Linux) HOST_TAG="linux-x86_64" ;;
esac
TOOLCHAIN="$NDK/toolchains/llvm/prebuilt/$HOST_TAG/bin"
if [ ! -d "$TOOLCHAIN" ]; then
  TOOLCHAIN="$NDK/toolchains/llvm/prebuilt/$(ls "$NDK/toolchains/llvm/prebuilt" | head -1)/bin"
fi
API=29

cd "$MOBILE/core"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$TOOLCHAIN/aarch64-linux-android${API}-clang"
export CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER="$TOOLCHAIN/armv7a-linux-androideabi${API}-clang"
export CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER="$TOOLCHAIN/x86_64-linux-android${API}-clang"
export CC_aarch64_linux_android="$TOOLCHAIN/aarch64-linux-android${API}-clang"
export AR_aarch64_linux_android="$TOOLCHAIN/llvm-ar"
export CC_armv7_linux_androideabi="$TOOLCHAIN/armv7a-linux-androideabi${API}-clang"
export AR_armv7_linux_androideabi="$TOOLCHAIN/llvm-ar"
export CC_x86_64_linux_android="$TOOLCHAIN/x86_64-linux-android${API}-clang"
export AR_x86_64_linux_android="$TOOLCHAIN/llvm-ar"

# 16 KB page alignment for Android 15+ on 64-bit ABIs.
export CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384"
export CARGO_TARGET_X86_64_LINUX_ANDROID_RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384"

JNI="$MOBILE/android/app/src/main/jniLibs"
mkdir -p "$JNI/arm64-v8a" "$JNI/armeabi-v7a" "$JNI/x86_64"

cargo build $CARGO_PROFILE_FLAG --target aarch64-linux-android --lib
cargo build $CARGO_PROFILE_FLAG --target armv7-linux-androideabi --lib
cargo build $CARGO_PROFILE_FLAG --target x86_64-linux-android --lib

cp "target/aarch64-linux-android/$PROFILE/libhoot_mobile_core.so" "$JNI/arm64-v8a/"
cp "target/armv7-linux-androideabi/$PROFILE/libhoot_mobile_core.so" "$JNI/armeabi-v7a/"
cp "target/x86_64-linux-android/$PROFILE/libhoot_mobile_core.so" "$JNI/x86_64/"

mkdir -p "$MOBILE/android/app/src/main/java"
cargo run --quiet --bin uniffi-bindgen -- generate \
  --library "target/aarch64-linux-android/$PROFILE/libhoot_mobile_core.so" \
  --language kotlin --out-dir "$MOBILE/android/app/src/main/java" --no-format
echo "Built Android core libraries in $JNI"
