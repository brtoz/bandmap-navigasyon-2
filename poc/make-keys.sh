#!/usr/bin/env bash
# Creates ONE signing identity for the PoC and exports it in both formats:
#   poc/signing/bandmap-poc.p12 + keystore.properties  -> signs the Android APK (Gradle)
#   poc/band/sign/{debug,release}/{private,certificate}.pem -> signs the band .rpk (aiot-toolkit)
# Mi Fitness relays interconnect messages only between a phone app and a band app that share the
# package name AND the signing certificate, so both builds must come from this key.
# Idempotent: an existing key is never regenerated. Nothing here is committed (.gitignore).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SIGN="$HERE/signing"
P12="$SIGN/bandmap-poc.p12"
PROPS="$SIGN/keystore.properties"
ALIAS=bandmap
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if [[ ! -f "$P12" ]]; then
  mkdir -p "$SIGN"
  PASS="$(openssl rand -hex 24)"
  openssl req -newkey rsa:2048 -nodes -x509 -days 10950 -subj "/CN=BandMap PoC/O=Personal" \
    -keyout "$TMP/private.pem" -out "$TMP/certificate.pem" 2>/dev/null
  openssl pkcs12 -export -name "$ALIAS" -inkey "$TMP/private.pem" -in "$TMP/certificate.pem" \
    -out "$P12" -passout "pass:$PASS"
  printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=%s\nkeyPassword=%s\n' "$P12" "$PASS" "$ALIAS" "$PASS" > "$PROPS"
  chmod 600 "$P12" "$PROPS"
  echo "Created $P12 (back it up privately: a new key means reinstalling both apps)"
else
  PASS="$(sed -n 's/^storePassword=//p' "$PROPS")"
  openssl pkcs12 -in "$P12" -passin "pass:$PASS" -nocerts -nodes 2>/dev/null | openssl pkey -out "$TMP/private.pem"
  openssl pkcs12 -in "$P12" -passin "pass:$PASS" -clcerts -nokeys 2>/dev/null | openssl x509 -out "$TMP/certificate.pem"
  echo "Key exists: reusing $P12"
fi
for kind in debug release; do
  mkdir -p "$HERE/band/sign/$kind"
  cp "$TMP/private.pem" "$TMP/certificate.pem" "$HERE/band/sign/$kind/"
  chmod 600 "$HERE/band/sign/$kind/private.pem"
done
echo "Certificate SHA-256 (the APK's signer must show the same):"
openssl x509 -in "$TMP/certificate.pem" -noout -fingerprint -sha256
