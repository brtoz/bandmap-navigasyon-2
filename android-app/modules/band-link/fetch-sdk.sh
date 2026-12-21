#!/usr/bin/env bash
# Downloads Xiaomi's official interconnect demo bundle and extracts the xms-wearable SDK's
# classes.jar into android/libs/. The bundle is linked from Xiaomi's interconnect page:
# https://iot.mi.com/vela/quickapp/en/features/network/interconnect.html
# The SDK has no licence file, so it is fetched here and not committed.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
URL="https://cdn.cnbj3-fusion.fds.api.mi-img.com/quickapp-vela/interconnect_dev_test_demo.zip"
AAR="xms-wearable-lib_1.4_release.aar"
AAR_SHA="9c40fd1c5409bb948523d503af71e2978ae522c35636afe7d64f474c0f6bc195"
DEST="$HERE/android/libs/xms-wearable-1.4.jar"
if [[ -f "$DEST" ]]; then echo "SDK already present"; exit 0; fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/demo.zip" "$URL"
unzip -q -j "$TMP/demo.zip" "interconnect_dev_test_demo/libs/$AAR" -d "$TMP"
echo "$AAR_SHA  $TMP/$AAR" | sha256sum -c --quiet
unzip -q -j "$TMP/$AAR" classes.jar -d "$TMP"
mkdir -p "$HERE/android/libs" && cp "$TMP/classes.jar" "$DEST"
echo "SDK -> android/libs/$(basename "$DEST")"
