# BandMap architecture

Three parts with one-way dependencies:

```
android-app/src
  app/ (screens) ──► features/navigation ──► navigation-engine   (pure logic)
        │                    │
        ▼                    ▼
     store/  ◄──────────  services/  (routing, geocoding, location, band: interfaces + adapters)

android-app/modules/trip-service Kotlin module: keeps a trip going while the phone is locked
android-app/modules/band-link   Kotlin module: Xiaomi's SDK, through Mi Fitness, to the band;
                                the installer for the band app, straight over Bluetooth
band-app/                       Vela JS app on the band (display, vibration)
poc/                            Phase 0 proof of concept (kept for reference)
```

## Rules

- `navigation-engine/` imports only types and geometry helpers. It has no timers, network or UI,
  so it is tested by feeding it recorded or simulated location fixes.
- Screens never call a concrete service. `services/index.ts` is the only place that picks
  implementations (Valhalla with OSRM behind it, Photon with Nominatim behind it, device location,
  band transport).
- The band is optional. The trip session sends to the band only when the link reports
  `connected`; a failed send never affects navigation on the phone.

## Data flow during a trip

1. `LocationProvider.watch` delivers a fix (GPS, or the simulator).
2. `NavigationEngine.update(fix)` snaps it to the route and returns the new `NavigationState`
   plus events: `alert`, `step_changed`, `off_route`, `back_on_route`, `arrived`.
3. The session writes the state to the store; the navigate screen re-renders.
4. `BandUpdatePolicy.next(state, events, settings)` decides whether the band needs a message:
   only when the displayed maneuver, rounded distance or street changes, when an event should
   vibrate, or on a 10 s heartbeat. The heartbeat goes on without fixes and after the arrival, until
   the trip is closed.
5. On `off_route` the session asks the `RoutingProvider` for a new route (at most once every
   8 s) and hands it to the engine.

## Engine behaviour worth knowing

- **Snapping** searches only a window around the last known position (60 m back, 500 m ahead when
  driving), so a route that crosses itself cannot make the position jump. After a gap without
  fixes, such as a tunnel, the window grows with the time that passed. While off route the
  whole route is searched so the traveller can rejoin anywhere.
- **Off route** needs several consecutive fixes outside the corridor (50 m plus the fix's own
  accuracy, three fixes when driving). One bad fix does nothing.
- **Alerts** fire once per threshold per maneuver, tightest first. Entering a short street inside
  the 100 m threshold gives one alert, not one for 500, 200 and 100.
- **Thresholds** differ by travel mode and come from the user's settings.

## Phone ⇄ band message

Phone → band, JSON with short keys (about 90 bytes):

| Key | Meaning |
|---|---|
| `t` | `"nav"` |
| `seq` | Sequence number; the band acknowledges it and never vibrates twice for one |
| `m` | Maneuver: `straight`, `turn_left`, `turn_right`, `slight_*`, `sharp_*`, `uturn`, `roundabout`, `arrive` |
| `d` | Distance to the maneuver in metres, rounded as displayed |
| `s` | Street the maneuver leads onto (optional) |
| `v` | Speed in km/h (optional) |
| `lim` | Posted speed limit in km/h (optional) |
| `el` | Estimated limit, sent instead of `lim` when none is posted; the band draws a grey ring, an older band app nothing |
| `eta` | Arrival time `HH:MM` (optional) |
| `rem` | Distance left to the destination, metres |
| `dur` | Time left, minutes |
| `p` | Trip progress, 0..100 |
| `vib` | 1 short, 2 long (optional) |
| `o` | 1 while the traveller is off the route; the band shows its panel in amber |
| `l` | Language for the band's own words: `tr` or `en` |
| `map` | Map mode only: `r` route polyline as x,y pairs in band pixels inside the 212 × 360 map with the traveller at (106, 300) and the direction of travel pointing up; `s` side-road stubs as x0,y0,x1,y1; `m` the next maneuver point; `w` the turn arrow as a short line through that point and `a` its head's direction in sixteenths of a turn; `b` buildings as x,y,width,height boxes; `g` pixels a second the road moves towards the traveller, for gliding the map until the next message. The picture is drawn for about 0.4 s ahead, the assumed time a message takes to appear. Only one message is on its way at a time |

`{"t":"stop"}` ends the trip on the band.

Band → phone: `{"t":"hello","v":3}` when the band app opens, `{"t":"ack","seq":n}` per message.
On a global Band 11 Mi Fitness does not deliver either of them.

The transport is Xiaomi's `xms-wearable` SDK through Mi Fitness (see
[PHASE0_FEASIBILITY.md](PHASE0_FEASIBILITY.md)), wrapped by the Kotlin module in
`android-app/modules/band-link` and by `XmsBandConnection` on the TypeScript side. Which fields
the band shows is decided on the phone: a field the user switched off is not sent.

Link handling: the app tries to connect when it opens; during a trip a lost link is retried every
15 s; three failed sends in a row, or Mi Fitness stopping, mark the link as lost. When the link
closes during a trip or no message arrives for 25 s, the band takes the old instruction, speed, limit
and map off the screen and shows a red panel with "Bağlantı yok" ("Not connected"), so that an old
turn is never taken for a current one. The next message restores everything. After an arrival silence
is normal and no notice appears. Without a trip the notice is only the panel's last line, where
"Hazır" ("Ready") stands otherwise.

The band is asked to keep its screen on while messages come in, and for two minutes after the last
message or touch.

## Installing the band app

Mi Fitness cannot install an app from a file, so for this one job the phone app talks to the band
itself. Everything else, the whole of navigation included, goes through Mi Fitness.

```
Installing:       BandMap ── Bluetooth Classic (serial port) ──► band
Everything else:  BandMap ── Xiaomi SDK ──► Mi Fitness ── Bluetooth ──► band
```

1. **Key.** The band accepts only a phone that proves it knows the band's 16-byte key. Mi Fitness writes
   the key into the log it can export to `Download/wearablelog`. The user picks that zip; the Kotlin
   module reads it as a stream, without unpacking it to disk, and takes the newest key of a paired Band 11
   together with its device id (`did`).
2. **Band.** The module looks the band up among the phone's paired Bluetooth devices. It does not scan
   and never creates or removes a pairing.
3. **Session.** Both sides prove the key to each other; a wrong or outdated key is noticed before the
   phone answers the band's challenge. The key itself is never sent.
4. **Install.** The signed `.rpk` from the APK's assets is sent in blocks and the band installs it. When
   the band reports a part it kept from an interrupted transfer of the same file, only the rest is sent.
5. **Close.** During the install the normal link stays closed, also for a trip started meanwhile. The
   connection is closed at once, also on failure, so that Mi Fitness can take it back.

Rules:

- The key stays inside the Kotlin module, in memory only. It is never written to disk, logged, sent
  anywhere or handed to JavaScript, and it is dropped when the user leaves the install screen. Only the
  `did`, an identifier and not a key, is saved: the normal link needs it on a global Band 11. The app's
  data is excluded from the phone's backup (`allowBackup`).
- The installer sends no pairing, unpairing, reset or firmware commands. Unpairing is never asked of
  the user either, because it can change the key.
- The band accepts one connection at a time. If Mi Fitness holds it, the app explains step by step how
  to free it, starting with a plain retry. After such a failure BandMap does not connect to the band by
  itself at its next start, because that would start Mi Fitness.
- The protocol is not published by Xiaomi. A firmware update can break the installer; installing with
  AstroBox stays documented as the way around it.
- The release workflow builds and signs the `.rpk` first, puts it into the APK, and refuses to publish
  when the bundled copy differs from the published one or the two certificates differ.

**Status: worked on the owner's global Band 11 with a Xiaomi phone (1.6.1).** Not known: other phone
brands, and whether force-stopping Mi Fitness
always frees the band on Xiaomi phones, where a system app may hold the connection.

## Navigation with the phone locked

The trip itself stays in JavaScript (`NavigationSession`). `modules/trip-service` removes the three things
that would stop it once the app leaves the screen:

- **Location.** expo-location ends its watch in the background. The module has its own watch on the
  same Google location provider, and a foreground service of type `location` keeps the fixes coming.
- **Timers.** React Native stops `setTimeout` and `setInterval` in the background unless a headless task
  is active, so an empty one runs during the trip. Band heartbeats and request timeouts depend on it.
- **Sleep.** A partial wake lock, for 12 hours at most.

The service starts only from the open app, so `ACCESS_BACKGROUND_LOCATION` is not requested. The
notification shows the next turn and can end the trip; swiping the app away ends it too. A minute after
arrival the service stops. Refusing notifications only hides the notification. **Not yet tried on a phone.**

## Data sources

Researched in December 2026 against the services' own documentation and live requests.

Used:

| Source | Used for | How |
|---|---|---|
| OpenStreetMap | All road, place, building and speed-limit data | Through the services below |
| OpenFreeMap + OpenMapTiles schema | Phone base map; building outlines sent to the band | Vector tiles and fonts with BandMap's own style; z14 tiles for the band; no key |
| Mapzen Terrain Tiles | Hillshade on the phone map | `raster-dem` source, terrarium encoding, AWS Open Data bucket, no key |
| MapLibre | Map rendering on the phone | MapLibre Native (Android), MapLibre GL JS (browser build) |
| Geoapify, through the Worker in `proxy/` that holds the key | Search, suggestions, reverse geocoding; estimated speed limits | `GET /v1/geocode/autocomplete`, `/v1/geocode/reverse`, `POST /v1/mapmatching` with the route's own shape |
| Photon | The same search work when Geoapify fails | `GET /api/`, `GET /reverse` on `photon.komoot.io` |
| Valhalla | Routes, alternatives, speed limits, side roads | `POST /route`, `POST /trace_attributes` (`edge_walk`) on the FOSSGIS server |
| Nominatim, OSRM | Fallbacks | Used only after the primary service fails |

Details that matter in the code:

- Valhalla lengths and speed limits follow the request's `units`, so both calls pin `kilometers`.
- `trace_attributes` edge shape indices refer to the same points as the `/route` shape (polyline
  with 6 decimals), so limits and junctions are placed by index, without map matching on the phone.
- An intersecting edge is drawn as a side road only when the traveller could turn into it
  (`driveability`, `cyclability` or `walkability` for the travel mode); zebra crossings, pavements,
  stairs and one-way roads that only lead into the junction are never drawn.
- Valhalla's "enter roundabout" and "exit roundabout" maneuvers are merged into one step that
  carries the exit number and the name of the road the exit leads to.
- `speed_limit` can be the string `unlimited`; it is kept as 0, so no sign and no estimate is shown.
- Geoapify's `speed_limit` is filled for every road: it equals the posted limit where OpenStreetMap
  has one and the usual limit of the road class where it has not (checked on recorded answers for the
  same Istanbul route). The answer does not say which is which, so all of it is treated as an
  estimate and a posted limit from Valhalla always wins.
- On the phone the camera and the arrow move along the route's own line between two fixes
  (`useGlide`), ten times a second. Moving straight from fix to fix would cut corners.
- The band's scale changes with the situation (`bandScale`): closer near a turn, wider above 85 km/h.
- Photon reads `Accept-Language` when `lang` is missing, so `lang=default` is always sent.
