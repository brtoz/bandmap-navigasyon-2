# BandMap band app

Vela JS quick app for the Xiaomi Smart Band 10 / 11 (212 × 520). It shows what the BandMap Android
app sends: arrival time, maneuver arrow, distance, street, speed limit and speed, time and distance
left, trip progress. It vibrates when a message asks for it and answers every message.

**Status: runs on the owner's Band 11. The changes in versions 1.5.2 and 1.6.0 have been checked in
the preview and by tests only.**

![Band screens](../docs/img/band-screens-preview.png)

The picture is drawn in a browser by `node tools/preview.mjs` from the page's real template,
styles and code. It is not a photo of a band: the band's font and renderer differ.

Two full-screen views, switched on the band by a tap:

- **Map:** the route ahead fills the screen, heading up, with the time of day, the speed on
  the left, the speed limit on the right (red ring: posted, grey ring: estimated) and an instruction panel laid over it. The panel is green, amber
  while off route, and red when the phone is gone during a trip.
- **Text:** time of day, a large arrow, distance, street, speed, then time left, distance left,
  arrival time and a progress bar.

Map with real building data, drawn from the messages of a simulated trip through Istanbul:

![Map with buildings](../docs/img/band-map-real-data.png)

On the map: buildings as grey blocks (outlines read by the phone from the map's own
OpenStreetMap tiles and sent as boxes), the route as a smooth blue line, a white arrow over the
road at the next turn, and the traveller as a blue arrow.

The band has no canvas. A road is a row of round dots placed closer together than their own
size, which reads as a smooth line; side roads are shorter grey rows. Rotated bars were tried
and dropped: on the Band 11 a rotation set through a style binding is applied when the element
is created but not when it changes, so the bars lay flat on every update after the first.

Seen on the owner's Band 11: map, position marker, Turkish letters, a real trip with GPS.
The band's own swipe gesture leaves the app. The page must not listen to swipes or handle
"back": versions 1.5.2 and 1.6.0 did, and the gesture stopped working (fixed in 1.6.1, not yet
confirmed on the band).
**Not yet confirmed there:** how smoothly the map glides between two messages (one layer holding
about 190 elements is moved four times a second); the two-line texts; vibration; whether messages
still arrive after the screen has gone off.

The app asks the band to keep the screen on, and stops asking when nothing has arrived and nobody
has touched it for two minutes. After an arrival the phone's repeated messages do not count.

Removing an app from the band: AstroBox → Quick apps → the app's ⋯ → Uninstall.

## Build

```bash
npm install
```

Signing keys must be the Android app's (`../poc/make-keys.sh` creates them; copy `sign/` from
`../poc/band/sign`). Without a `sign/` folder the toolkit signs with a built-in key and Mi Fitness
then refuses to relay messages.

```bash
npm test
```

```bash
npx aiot build
```

Output: `dist/com.bandmap.app.debug.<version>.rpk`. The package name in `src/manifest.json` must
equal the Android app's (`com.bandmap.app`), and `versionName` there, `VERSION` in
`src/pages/index/index.ux` and `version` in `../android-app/app.json` must be the same; the release
workflow stops when they differ. Raise `versionCode` with every release.

The release workflow puts the signed file into the Android app as
`../android-app/modules/band-link/android/src/main/assets/bandmap-band.rpk`. For a local build of the
Android app, copy it there by hand and do not commit it. Without it the app says that it contains no band app.

## Install on the band

Mi Fitness cannot install a local `.rpk`. There are two ways.

**Inside BandMap (the normal way since 1.6.0):** Bileklik → Bileklik uygulamasını kur (Band →
Install the band app). It asks for the log exported from Mi Fitness, finds the band's key in it and
sends the bundled file to the band over Bluetooth. The steps are in the [main README](../README.md#kurulum-kullanıcı);
how it works is in [the architecture notes](../docs/ARCHITECTURE.md#installing-the-band-app).
**It has not been tried on a real band yet.**

- The log holds the band's secret key and personal data. Never share it or attach it to a report.
- The key stays on the phone: it is kept in memory only and dropped when the install screen is left.
- Do not unpair or reset the band for this; that can change its key.

**With AstroBox (the fallback; the band app first ran on a band this way):**

1. Copy the `.rpk` to the phone.
2. Close Mi Fitness. Open AstroBox and connect to the band. AstroBox needs the band's auth key:
   either sign in to your Xiaomi account inside it, or enter the key by hand if you have it.
   AstroBox re-pairs Bluetooth on every connect: accept both pairing prompts and do not close it
   while it is connecting.
3. QuickApp → pick the `.rpk`.
4. Close AstroBox and open Mi Fitness so it reconnects to the band.

A band app that is reinstalled keeps running its old code until it is closed on the band.

## Check it

In the Android app: home → the band chip → **Connect to band**, **Open app on band**,
**Send test instruction**. The band should show a left turn, 120 m, "Şehit Muhtar Caddesi", and
vibrate once; the phone should show an `ack` under "Last answer from the band".

On a global Band 11 no `ack` comes back: Mi Fitness does not pass the band's answers on. Things only a
real band can answer: whether vibration and keep-screen-on work.

## Messages

See [the architecture notes](../docs/ARCHITECTURE.md#phone--band-message).

Tap the screen to switch between the text and map views; swipe
sideways to leave (the system's own gesture).

The time of day is at the top. The state is the last line of the map view's panel and, in the text
view, the line above the distance left. In Turkish / English, as the phone asks:

| Line | Meaning |
|---|---|
| `Hazır` / `Ready` | Linked, no trip |
| `7 dk · 14:45` | Trip running: time left (the text view shows the arrival time below it) |
| `14:45` | Arrived; the map view also says `Vardınız` / `Arrived` |
| `Bağlantı yok` / `Not connected` | No link, no trip |
| `Telefona bakın` / `Check the phone`, under `Bağlantı yok` | The link closed or no message came for 25 s during a trip. The old instruction, speed and map are taken off the screen; the next message brings them back |
