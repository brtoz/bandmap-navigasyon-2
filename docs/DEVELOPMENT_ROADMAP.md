# Development roadmap

Status on 2026-12-22.

| Phase | Scope | Status |
|---|---|---|
| 0 Feasibility | Report, proof of concept that builds | Report done. **PoC not yet run on a band** |
| 1 Android foundation | App shell, search, location, map | Built; runs on the owner's phone |
| 2 Navigation engine | Routing, step tracking, alerts, off-route, rerouting, arrival | Built and unit-tested; driven once with real GPS on an earlier version |
| 3 Band integration | Native module around Xiaomi's SDK, band text screen, vibration, reconnect | Works on the owner's Band 11 (global): the phone connects by device id and the band shows the test instruction. A full trip, vibration, accents and exit are not yet confirmed |
| 4 Map mode | Route map on the band | Works on the owner's Band 11: the route ahead, side roads and the next turn, heading up, drawn as rotated bars. A picture map with streets and buildings would need image transfer and is not built |
| 5 Customization | Display switches, settings sync | Switches for what the band shows exist and take effect; the view (map or details) is chosen on the band. A live preview in the phone app is not built |
| 6 Hardening | Devices, background, battery | Not started |

## Open items carried forward

- On a global Band 11, Mi Fitness does not list the band, so the user has to enter its device id
  once. Reading it from an exported Mi Fitness log inside the app would remove that step.
- Confirm on the band: a whole simulated trip, vibration, Turkish letters, swipe-right exit,
  keep-screen-on.
- Drive or walk a real route with the current version (a real GPS trip was made with an earlier one).
- Navigation in the background (foreground service) is not implemented.
- Speed limits: posted ones via Valhalla (1.4.0), estimates for the rest via Geoapify (1.5.0). Camera warnings have no open data source.
- Search suggestions while typing: Photon (1.4.0, works on the phone), Geoapify through a proxy (1.5.1); own Photon instance before release.
- Replace the shared community routing server before release.
- The phone app and band app share the package `com.bandmap.app` and one signing key, which is
  not in the repository. Keep the key (`poc/signing/`) backed up: a new key means reinstalling both.
