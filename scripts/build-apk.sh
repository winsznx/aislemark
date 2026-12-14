#!/usr/bin/env bash
# Builds the signed release APK locally. Signing values come from a properties file kept outside
# the repo (default ~/.aislemark-release/signing.properties); without it the APK is debug-signed.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SIGNING="${AISLEMARK_SIGNING:-$HOME/.aislemark-release/signing.properties}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export EXPO_NO_GIT_STATUS=1 CI=1

cd "$ROOT/app"
if [ "${SKIP_PREBUILD:-0}" != "1" ]; then
  bunx expo prebuild --platform android --clean --no-install
fi
echo "sdk.dir=$ANDROID_HOME" > android/local.properties

if [ -f "$SIGNING" ]; then
  while IFS='=' read -r key value; do
    [ -n "$key" ] && export "ORG_GRADLE_PROJECT_${key}=${value}"
  done < "$SIGNING"
else
  echo "No signing properties at $SIGNING: building a debug-signed release APK" >&2
fi

cd android
./gradlew --no-daemon assembleRelease -PreactNativeArchitectures=arm64-v8a "$@"
APK="$ROOT/app/android/app/build/outputs/apk/release/app-release.apk"
mkdir -p "$ROOT/dist"
cp "$APK" "$ROOT/dist/aislemark.apk"
ls -la "$ROOT/dist/aislemark.apk"
