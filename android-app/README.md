# BandMap Android app

React Native (Expo development build) app: search a place, preview routes, navigate turn by turn.
The band link (`modules/band-link`, Xiaomi's SDK through Mi Fitness) is built in but has not yet
run against a real band; see `../band-app/README.md`.

## Run and build

```bash
npm install
```

```bash
npm test
```

```bash
npm run typecheck && npm run lint
```

Android (needs JDK 17+, Android SDK 37, NDK 27.1; Expo Go is not enough because MapLibre is native):

```bash
modules/band-link/fetch-sdk.sh
```

```bash
npx expo prebuild --platform android
```

```bash
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Browser, for checking flows during development (the product is the Android app):

```bash
npm run web
```

## Layout

| Path | Contents |
|---|---|
| `src/app/` | Screens (Expo Router): home, search, pick on map, route preview, navigate, settings, credits |
| `src/navigation-engine/` | Pure TypeScript: route snapping, step tracking, alerts, off-route detection, arrival, trip simulator, band update policy. No UI or network imports |
| `src/services/` | Adapters behind interfaces: `RoutingProvider` (Valhalla, OSRM as fallback), `GeocodingProvider` (Photon, Nominatim as fallback), `LocationProvider` (device, simulated), `BandConnectionManager` |
| `src/features/navigation/` | Trip session (engine + location + rerouting + band) and route planning |
| `src/store/` | Zustand: saved settings and recent places; in-memory trip state |
| `modules/band-link/` | Kotlin Expo module around Xiaomi's `xms-wearable` SDK (fetched by `fetch-sdk.sh`, not committed) |
| `src/components/` | Map (`MapView.tsx` native MapLibre, `MapView.web.tsx` MapLibre GL JS), UI parts |
| `src/i18n/` | Turkish (default) and English (on a device set to English) strings |
| `tools/gen_icons.py` | Draws the app icons |
| `src/config/` | Service URLs, map style, defaults |

## Services and their limits

- **Map tiles:** OpenFreeMap dark style (OpenStreetMap data, OpenMapTiles schema). Attribution is
  shown on the map and in the credits screen.
- **Terrain:** Mapzen Terrain Tiles from the AWS Open Data bucket (terrarium encoding) drawn as a
  hillshade layer under buildings and roads. Can be switched off in settings.
- **Routing:** Valhalla on `valhalla1.openstreetmap.de` (FOSSGIS). `/route` gives routes and
  alternatives; one `/trace_attributes` call for the route being driven gives posted speed limits
  and the side roads at each junction. Terms: one request a second (enforced by `Throttle`), no
  availability promise, and a recommendation not to build the address into the app
  (today it is a build-time constant). The limit is shared with the OSRM fallback. When it cannot be reached the app
  falls back to OSRM on `routing.openstreetmap.de`, which has no speed limits.
- **Search:** Photon on `photon.komoot.io`, with suggestions after a 500 ms pause in typing and at
  least 3 characters, a result cache and spaced requests. The server accepts `lang` only as
  `default`, `en`, `de` or `fr` and rejects unknown parameters with 400. When it fails the app
  falls back to public Nominatim for a minute; Nominatim forbids search-as-you-type, so
  suggestions pause and the search runs on submit.
- **Speed limits:** shown for car routes where OpenStreetMap has a `maxspeed`; never guessed.
- **Cameras:** not implemented.
- All of these are shared community servers: fine for development, replace with your own before release.

Still needed before a public release: switching services without an app update (Nominatim's
policy), a contact e-mail address on the project page and store entry (FOSSGIS terms), and the full
licence texts of the bundled libraries inside the app.

## What has and has not been checked

- Unit tests cover the engine, the Valhalla and OSRM conversions (against recorded real
  responses), the Photon and Nominatim clients, both fallback wrappers and the band update policy.
- The whole flow (search, route preview, simulated trip, arrival, recents, settings) was run in a
  browser against live Valhalla and OpenFreeMap. Photon could not be reached from that machine, so
  the run used the Nominatim fallback; the Photon client is tested only with recorded answers.
- The release APK starts and runs on the owner's phone.
- Version 1.4.0 (Photon, Valhalla, speed limits, terrain shading) has not been run on a phone yet;
  the terrain layer in particular was only seen in the browser build.
- The band link and a real GPS trip were seen working on the owner's phone and band with earlier
  versions.
- **Not checked:** behaviour in the background. Navigation
  currently runs only while the app is on screen.
