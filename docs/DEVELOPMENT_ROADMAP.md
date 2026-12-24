# Development roadmap

Status on 2026-12-24 (version 1.6.0).

| Phase | Scope | Status |
|---|---|---|
| 0 Feasibility | Report, proof of concept that builds | Done. The PoC itself was never run on a band; the real apps answered its questions |
| 1 Android foundation | App shell, search, location, map | Built; runs on the owner's phone |
| 2 Navigation engine | Routing, step tracking, alerts, off-route, rerouting, arrival | Built and unit-tested; driven once with real GPS on an earlier version |
| 3 Band integration | Native module around Xiaomi's SDK, band text screen, vibration, reconnect | Works on the owner's Band 11 (global): the phone connects by device id and the band shows the test instruction. A real trip with GPS, Turkish letters and leaving by a sideways swipe were seen. Vibration is not yet confirmed |
| 4 Map mode | Route map on the band | Works on the owner's Band 11: the route ahead, side roads and the next turn, heading up, drawn as rows of dots. Buildings are drawn as blocks; streets off the route are not |
| 5 Customization | Display switches, settings sync | Switches for what the band shows exist and take effect; the view (map or details) is chosen on the band. A live preview in the phone app is not built |
| 6 Hardening | Devices, background, battery | Started: the installer inside the app, a clear notice for a lost link, signing kept apart from the app build |

## Open items carried forward

- **Try the installer in the app on a real band** (built in 1.6.0, never run against one): with Mi
  Fitness connected, after force-stopping it, on a Xiaomi and on another phone; whether Mi Fitness
  reconnects by itself afterwards and the key stays the same.
- The device id is now read from the exported Mi Fitness log (1.6.0); typing it in remains possible.
- Confirm on the band: vibration, keep-screen-on and whether messages still arrive after the screen has
  gone off, the red notice for a lost link, the arrival screen.
- Deploy the proxy again: since 1.6.0 it counts an IPv6 network as one caller.
- Drive or walk a real route with the current version (a real GPS trip was made with an earlier one).
- Navigation in the background (foreground service) is not implemented.
- Speed limits: posted ones via Valhalla (1.4.0), estimates for the rest via Geoapify (1.5.0). Camera warnings have no open data source.
- Search suggestions while typing: Photon (1.4.0, works on the phone), Geoapify through a proxy (1.5.1); own Photon instance before release.
- Replace the shared community routing server before release.
- The phone app and band app share the package `com.bandmap.app` and one signing key, which is
  not in the repository. Keep the key (`poc/signing/`) backed up: a new key means reinstalling both.
