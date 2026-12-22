# BandMap architecture

Three parts with one-way dependencies:

```
android-app/src
  app/ (screens) ──► features/navigation ──► navigation-engine   (pure logic)
        │                    │
        ▼                    ▼
     store/  ◄──────────  services/  (routing, geocoding, location, band: interfaces + adapters)

android-app/modules/band-link   Kotlin module: Xiaomi's SDK, through Mi Fitness, to the band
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
   vibrate, or on a 10 s heartbeat.
5. On `off_route` the session asks the `RoutingProvider` for a new route (at most once every
   8 s) and hands it to the engine.

## Engine behaviour worth knowing

- **Snapping** searches only a window around the last known position (60 m back, 500 m ahead when
  driving), so a route that crosses itself cannot make the position jump. While off route the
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
| `map` | Map mode only: `r` route polyline as x,y pairs in band pixels inside the 212 × 360 map with the traveller at (106, 300) and the direction of travel pointing up; `s` side-road stubs as x0,y0,x1,y1; `m` the next maneuver point; `w` the turn arrow as a short line through that point and `a` its head's direction in sixteenths of a turn; `b` buildings as x,y,width,height boxes |

`{"t":"stop"}` ends the trip on the band.

Band → phone: `{"t":"hello","v":2}` when the band app opens, `{"t":"ack","seq":n}` per message.

The transport is Xiaomi's `xms-wearable` SDK through Mi Fitness (see
[PHASE0_FEASIBILITY.md](PHASE0_FEASIBILITY.md)), wrapped by the Kotlin module in
`android-app/modules/band-link` and by `XmsBandConnection` on the TypeScript side. Which fields
the band shows is decided on the phone: a field the user switched off is not sent.

Link handling: the app tries to connect when it opens; during a trip a lost link is retried every
15 s; three failed sends in a row, or Mi Fitness stopping, mark the link as lost. The band shows
`NO PHONE` when the link closes or no message arrives for 25 s.

## Data sources

Researched in December 2026 against the services' own documentation and live requests.

Used:

| Source | Used for | How |
|---|---|---|
| OpenStreetMap | All road, place, building and speed-limit data | Through the services below |
| OpenFreeMap + OpenMapTiles schema | Phone base map; building outlines sent to the band | Vector tiles and fonts with BandMap's own style; z14 tiles for the band; no key |
| Mapzen Terrain Tiles | Hillshade on the phone map | `raster-dem` source, terrarium encoding, AWS Open Data bucket, no key |
| MapLibre | Map rendering on the phone | MapLibre Native (Android), MapLibre GL JS (browser build) |
| Geoapify (only with a key) | Search, suggestions, reverse geocoding; estimated speed limits | `GET /v1/geocode/autocomplete`, `/v1/geocode/reverse`, `POST /v1/mapmatching` with the route's own shape |
| Photon | The same search work without a key or when Geoapify fails | `GET /api/`, `GET /reverse` on `photon.komoot.io` |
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

Not used, and why:

| Source | Finding |
|---|---|
| Esri World Imagery | The keyless tile endpoint answers, but Esri's terms tie it to Esri software or a paid subscription. The licensed route (ArcGIS Location Platform static basemap tiles) needs an account and a token inside the app. Left out until the owner decides |
| Foursquare OS Places | Distributed as bulk files behind an account and token; no public query service |
| Overture Maps | Bulk GeoParquet, plus PMTiles archives that Overture marks "don't use in production" and deletes after 60 days. No search or routing service. A z14 buildings tile in Istanbul is about 0.36 MB compressed |
| Microsoft Building Footprints | Bulk files per region only; already merged into Overture's buildings theme |
| MapLibre on the watch | The band has no canvas to draw on, so the phone computes the picture and the band shows boxes and dots |

Any of these can be added later behind the existing interfaces (`GeocodingProvider`,
`RoutingProvider`, `BuildingSource`) once there is a server or a key to use them with.
