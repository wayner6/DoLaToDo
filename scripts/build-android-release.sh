#!/usr/bin/env bash
# 构建 Android 发布包，并确认它用的是正式签名。需先执行 expo prebuild。
set -euo pipefail
cd "$(dirname "$0")/.."

EXPECTED=$(grep -v '^#' apps/mobile/release-cert-sha256.txt | tr -d '[:space:]' | tr 'A-F' 'a-f' || true)
# 只打包真手机用的架构；x86 仅供模拟器使用，会让安装包大将近一倍
ARGS=(assembleRelease --no-daemon "-PreactNativeArchitectures=arm64-v8a,armeabi-v7a")

if [ -n "${EXPECTED}" ]; then
  if [ -z "${ANDROID_KEYSTORE_BASE64:-}" ] || [ -z "${ANDROID_KEYSTORE_PASSWORD:-}" ]; then
    echo "release-cert-sha256.txt is set but the ANDROID_KEYSTORE_* secrets are missing" >&2
    exit 1
  fi
  KEYSTORE=$(mktemp)
  trap 'rm -f "${KEYSTORE}"' EXIT
  printf '%s' "${ANDROID_KEYSTORE_BASE64}" | base64 -d > "${KEYSTORE}"
  ARGS+=(
    "-Pandroid.injected.signing.store.file=${KEYSTORE}"
    "-Pandroid.injected.signing.store.password=${ANDROID_KEYSTORE_PASSWORD}"
    "-Pandroid.injected.signing.key.alias=dolatodo"
    "-Pandroid.injected.signing.key.password=${ANDROID_KEYSTORE_PASSWORD}"
  )
fi

(cd apps/mobile/android && chmod +x gradlew && ./gradlew "${ARGS[@]}")

if [ -z "${EXPECTED}" ]; then
  echo "::warning::APK is signed with the public debug key; see docs/release-signing.zh-CN.md"
  exit 0
fi
APK=apps/mobile/android/app/build/outputs/apk/release/app-release.apk
APKSIGNER=$(ls -d "${ANDROID_HOME:-$ANDROID_SDK_ROOT}"/build-tools/*/apksigner | sort -V | tail -1)
ACTUAL=$("${APKSIGNER}" verify --print-certs "${APK}" | sed -n 's/^.*certificate SHA-256 digest: *//p' | sort -u)
if [ "${ACTUAL}" != "${EXPECTED}" ]; then
  echo "APK certificate ${ACTUAL:-none} does not match ${EXPECTED}" >&2
  exit 1
fi
echo "APK signed with the release key"
