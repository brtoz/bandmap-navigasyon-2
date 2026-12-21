#!/usr/bin/env bash
# Downloads Xiaomi's official interconnect demo bundle and copies the xms-wearable SDK
# (xms-wearable-lib_1.4_release.aar) into app/libs/. The bundle is linked from Xiaomi's
# interconnect page: https://iot.mi.com/vela/quickapp/en/features/network/interconnect.html
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
URL="https://cdn.cnbj3-fusion.fds.api.mi-img.com/quickapp-vela/interconnect_dev_test_demo.zip"
AAR="xms-wearable-lib_1.4_release.aar"
SHA="9c40fd1c5409bb948523d503af71e2978ae522c35636afe7d64f474c0f6bc195"
DEST="$HERE/app/libs/$AAR"
if [[ -f "$DEST" ]] && echo "$SHA  $DEST" | sha256sum -c --quiet 2>/dev/null; then
  echo "SDK already present"; exit 0
fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/demo.zip" "$URL"
unzip -q -j "$TMP/demo.zip" "interconnect_dev_test_demo/libs/$AAR" -d "$TMP"
echo "$SHA  $TMP/$AAR" | sha256sum -c --quiet
mkdir -p "$HERE/app/libs" && cp "$TMP/$AAR" "$DEST"
echo "SDK -> app/libs/$AAR"
