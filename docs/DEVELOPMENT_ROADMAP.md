# Development roadmap

Status on 2026-12-25 (version 1.7.0).

| Phase | Scope | Status |
|---|---|---|
| 0 Feasibility | Report, proof of concept that builds | Done. The PoC itself was never run on a band; the real apps answered its questions |
| 1 Android foundation | App shell, search, location, map | Built; runs on the owner's phone |
| 2 Navigation engine | Routing, step tracking, alerts, off-route, rerouting, arrival | Built and unit-tested; used on real GPS trips, last with 1.6.1 |
| 3 Band integration | Native module around Xiaomi's SDK, band text screen, vibration, reconnect | Works on the owner's Band 11 (global): the phone connects by device id and the band shows the test instruction. A real trip with GPS, Turkish letters and leaving by a sideways swipe were seen. Vibration is not yet confirmed |
| 4 Map mode | Route map on the band | Works on the owner's Band 11: the route ahead, side roads and the next turn, heading up, drawn as rows of dots. Buildings are drawn as blocks; streets off the route are not |
| 5 Customization | Display switches, settings sync | Switches for what the band shows exist and take effect; the view (map or details) is chosen on the band. A live preview in the phone app is not built |
| 6 Hardening | Devices, background, battery | Started: the installer inside the app, a clear notice for a lost link, signing kept apart from the app build |

## Open items carried forward

- The installer in the app worked on the owner's Band 11 with a Xiaomi phone (1.6.1). Still to try:
  another phone brand; whether Mi Fitness
  reconnects by itself afterwards and the key stays the same.
- The device id is now read from the exported Mi Fitness log (1.6.0); typing it in remains possible.
- Confirm on the band: vibration, and whether messages still arrive after the screen has gone off. The
  red notice for a lost link, the arrival screen and the screen going off by itself were seen (1.6.1).
- Deploy the proxy again: since 1.6.0 it counts an IPv6 network as one caller.
- Navigation with the phone locked (foreground service, 1.7.0) has not been tried on a phone yet: whether
  HyperOS leaves BandMap and Mi Fitness running, and how much battery it takes.
- Speed limits: posted ones via Valhalla (1.4.0), estimates for the rest via Geoapify (1.5.0). Camera warnings have no open data source.
- Search suggestions while typing: Photon (1.4.0, works on the phone), Geoapify through a proxy (1.5.1); own Photon instance before release.
- Replace the shared community routing server before release.
- The phone app and band app share the package `com.bandmap.app` and one signing key, which is
  not in the repository. Keep the key (`poc/signing/`) backed up: a new key means reinstalling both.
