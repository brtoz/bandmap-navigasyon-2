# BandMap band app

Vela JS quick app for the Xiaomi Smart Band 10 / 11 (212 × 520). It shows what the BandMap Android
app sends: arrival time, maneuver arrow, distance, street, speed limit and speed, time and distance
left, trip progress. It vibrates when a message asks for it and answers every message.

**Status: runs on the owner's Band 11. Version 1.5.2 has been checked in the preview only.**

![Band screens](../docs/img/band-screens-preview.png)

The picture is drawn in a browser by `node tools/preview.mjs` from the page's real template,
styles and code. It is not a photo of a band: the band's font and renderer differ.

Two full-screen views, switched on the band by a tap (or a swipe up or down):

- **Map:** the route ahead fills the screen, heading up, with the time of day, the speed on
  the left, the speed limit on the right (red ring: posted, grey ring: estimated) and an instruction panel laid over it. The panel is green, amber
  while off route.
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
A sideways swipe leaves the app; the system does this, not the page.
**Not yet confirmed there:** how smoothly the map glides between two messages (one layer holding
about 190 elements is moved four times a second); the two-line texts; vibration.

Removing an app from the band: AstroBox → Quick apps → the app's ⋯ → Uninstall.

## Build

```bash
npm install
```

Signing keys must be the Android app's (`../poc/make-keys.sh` creates them; copy `sign/` from
`../poc/band/sign`). Without a `sign/` folder the toolkit signs with a built-in key and Mi Fitness
then refuses to relay messages.

```bash
npx aiot build
```

Output: `dist/com.bandmap.app.debug.<version>.rpk`. The package name in `src/manifest.json` must
equal the Android app's (`com.bandmap.app`).

## Install on the band

Mi Fitness cannot install a local `.rpk`; a third-party installer is needed. With AstroBox:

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

Things only a real band can answer: whether the firmware accepts the install at all, whether the
font draws Turkish letters, whether vibration and keep-screen-on work.

## Messages

See [the architecture notes](../docs/ARCHITECTURE.md#phone--band-message).

Tap the screen (or swipe up or down) to switch between the text and map views; swipe
sideways to leave (the system's own gesture).

Top line states: `BandMap <version>` (starting), `READY` (linked, no trip), the arrival time (trip running),
`NO PHONE` (link closed, or no message for 25 s during a trip).
