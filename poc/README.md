# BandMap Phase 0 proof of concept

Android companion → Mi Fitness → Xiaomi Smart Band 11 → navigation text on the band.

**Status: builds, not yet run on a band.** Both halves compile and are signed with the same
certificate. Nobody has installed them on a real Band 11 yet, so nothing below is proven until
the checklist at the end has been filled in.

![Band screens](../docs/img/poc-band-mock.png)

(The picture is a mock-up drawn in a browser, not a photo of a band.)

## What is in here

| Path | What it is |
|---|---|
| `band/` | Vela JS quick app (`com.bandmap.poc`). One page: link status, maneuver arrow, distance, street, speed and ETA, a message counter. Vibrates when a message asks for it. Replies `hello` and `ack` to the phone. |
| `android/` | Kotlin app with the same package name. Four buttons (connect, open the band app, send one instruction, run a 12-step scripted route) and a log. No GPS, routing or map. |
| `make-keys.sh` | Makes one signing key and exports it for both builds. Keys are never committed. |
| `android/fetch-sdk.sh` | Downloads Xiaomi's `xms-wearable-lib_1.4_release.aar` from Xiaomi's own demo bundle (checksum-verified). The SDK is not redistributed in this repository. |

## Build

Needs Node.js 18+, Python 3 with Pillow (only to redraw the icons), JDK 17+, the Android SDK
(platform 35, build-tools 35) and `openssl`.

```bash
./make-keys.sh
```

```bash
cd band && npm install && npx aiot build
```

```bash
cd android && ./fetch-sdk.sh && ./gradlew assembleDebug
```

Outputs: `band/dist/com.bandmap.poc.debug.0.1.0.rpk` and
`android/app/build/outputs/apk/debug/app-debug.apk`.

Both must come from the same `signing/` key. If the key is regenerated, uninstall and reinstall
both apps.

## Install

1. **Phone app:** install `app-debug.apk` on the Android phone that runs Mi Fitness.
2. **Band app:** Mi Fitness has no option to install a local `.rpk`. The route documented by
   [miband-dev](https://github.com/sohamashodiya/miband-dev) and tested there on a Band 11
   (firmware 4.100.139) is the third-party app **AstroBox**: copy the `.rpk` to the phone, open
   AstroBox → QuickApp → pick the file.

Read this before using AstroBox:

- AstroBox is a community app, not made or endorsed by Xiaomi. To get the band's auth key it asks
  you to sign in to your Xiaomi account inside it. Whether to do that is your decision; a unique
  password and two-factor authentication are sensible.
- Every AstroBox connect removes the phone's Bluetooth pairing with the band and creates it again.
  You will see two pairing prompts. Do not close AstroBox or retry while it is connecting: an
  interrupted connect can leave the band unpaired.
- Afterwards close AstroBox and open Mi Fitness so it reconnects to the band (it may ask to pair
  again). The PoC only works while Mi Fitness holds the connection.

## Test checklist

Run these in order and note the result of each. The phone app's log can be selected and copied.

| # | Step | Expected | What it proves |
|---|---|---|---|
| 1 | Open "BandMap PoC" on the band | Yellow `WAITING` or red `NO PHONE`, a straight arrow, `rx 0` | A custom Vela app installs and runs on the Band 11; the arrow PNG and text draw |
| 2 | Phone: **1 Connect to band** | Log shows the band's name, `Permission granted`, `Band app installed: true`, `Listening` | Mi Fitness accepts a sideloaded pair with matching package and certificate |
| 3 | Phone: **2 Open app on band** (with the band app closed) | The band app opens | The phone can launch the band app |
| 4 | Phone: **3 Send one instruction** | Band shows green `PHONE OK`, arrow, distance, street; phone log shows `band -> phone: {"t":"ack",...}` | Phone → band and band → phone messaging |
| 5 | Phone: **4 Run demo route** | 12 updates, 2 s apart; short vibration at 500/200/50 m, long at the turn | Update rate, vibration, no missed or repeated messages (`rx` count and `#seq` on the band) |
| 6 | Read the street names | `Lê Thánh Tôn`, `Şehit Muhtar Sokak`, `İstiklal Caddesi`, `Atatürk Bulvarı` with all accents | Whether the band's font covers Vietnamese and Turkish letters |
| 7 | Run the demo, lock the phone, put the PoC app in the background | Updates keep arriving, or stop | Background behaviour (a foreground service is planned for the real app) |
| 8 | Run the demo, walk out of Bluetooth range and back | Band shows `CLOSED`/`ERR`, then recovers, or does not | Reconnect behaviour |
| 9 | Swipe right on the band | The app closes | The exit route works (a band app that cannot be closed has to be uninstalled through AstroBox) |
| 10 | Leave the band app open for 2 minutes without touching it | Screen stays on, or sleeps | Whether `setKeepScreenOn` is honoured |

Useful when something fails:

```bash
adb logcat | grep -E "AppLinkLog|xms.wearable"
```
