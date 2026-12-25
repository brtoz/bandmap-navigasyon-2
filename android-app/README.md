# BandMap Android app

React Native (Expo development build) app: search a place, preview routes, navigate turn by turn.
The band link (`modules/band-link`, Xiaomi's SDK through Mi Fitness) works on the owner's Band 11.
The installer for the band app in the same module worked there too (1.6.1); see `../band-app/README.md`.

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

The app installs the band app from `modules/band-link/android/src/main/assets/bandmap-band.rpk`. The
file is not in the repository; the release workflow puts it there. For a local build, copy the output of
`../band-app` to that name before Gradle runs, or the app will say that it contains no band app.

```bash
npx expo prebuild --platform android
```

```bash
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Unit tests of the Kotlin module (the installer's log reader, encryption and messages):

```bash
cd android && ./gradlew :band-link:testDebugUnitTest
```

Gradle signs the APK with a throwaway debug key. For the phone to talk to the band it must be signed
with the same key as the band app: `zipalign` first, then `apksigner`, as in
`../.github/workflows/build.yml`.

Browser, for checking flows during development (the product is the Android app):

```bash
npm run web
```

## Layout

| Path | Contents |
|---|---|
| `src/app/` | Screens (Expo Router): home, search, pick on map, route preview, navigate, settings, credits |
| `src/navigation-engine/` | Pure TypeScript: route snapping, step tracking, alerts, off-route detection, arrival, trip simulator, band update policy. No UI or network imports |
| `src/services/` | Adapters behind interfaces: `RoutingProvider` (Valhalla, OSRM as fallback), `GeocodingProvider` (Geoapify, then Photon, then Nominatim), `SpeedLimitEstimator` (Geoapify), `LocationProvider` (device, simulated), `BandConnectionManager` |
| `src/features/navigation/` | Trip session (engine + location + rerouting + band) and route planning |
| `src/store/` | Zustand: saved settings and recent places; in-memory trip state |
| `modules/band-link/` | Kotlin Expo module around Xiaomi's `xms-wearable` SDK (fetched by `fetch-sdk.sh`, not committed), and the installer that sends the band app to the band |
| `src/components/` | Map (`MapView.tsx` native MapLibre, `MapView.web.tsx` MapLibre GL JS), UI parts |
| `src/i18n/` | Turkish (default) and English (on a device set to English) strings |
| `tools/gen_icons.py` | Draws the app icons |
| `src/config/` | Service URLs, map style, defaults |

## Services and their limits

- **Map tiles:** OpenFreeMap vector tiles (OpenStreetMap data, OpenMapTiles schema), drawn with BandMap's
  own dark style (`src/components/mapStyle.ts`). Attribution is
  shown on the map and in the credits screen.
- **Terrain:** Mapzen Terrain Tiles from the AWS Open Data bucket (terrarium encoding) drawn as a
  hillshade layer under buildings and roads. Can be switched off in settings.
- **Routing:** Valhalla on `valhalla1.openstreetmap.de` (FOSSGIS). `/route` gives routes and
  alternatives; one `/trace_attributes` call for the route being driven gives posted speed limits
  and the side roads at each junction. Terms: one request a second (enforced by `Throttle`), no
  availability promise, and a recommendation not to build the address into the app
  (today it is a build-time constant). The limit is shared with the OSRM fallback. When it cannot be reached the app
  falls back to OSRM on `routing.openstreetmap.de`, which has no speed limits.
- **Geoapify:** search and estimated speed limits, asked through the proxy in `../proxy`, which holds
  the API key; the app contains none. `EXPO_PUBLIC_GEOAPIFY_PROXY` in `android-app/.env.local` selects
  another proxy, or `none` for the open services alone. Free plan: 3000 credits a day, "Powered by
  Geoapify" shown under results and in the credits. A search costs 1 credit, a route's limits 1
  credit per 100 points (at most 100 a route).
- **Search when Geoapify fails or is switched off:** Photon on `photon.komoot.io`, with suggestions after a 500 ms pause in typing and at
  least 3 characters, a result cache and spaced requests. The server accepts `lang` only as
  `default`, `en`, `de` or `fr` and rejects unknown parameters with 400. When it fails the app
  falls back to public Nominatim for a minute; Nominatim forbids search-as-you-type, so
  suggestions pause and the search runs on submit.
- **Speed limits (car routes):** a limit in OpenStreetMap, from Valhalla, is shown as a red-ringed
  sign. Elsewhere Geoapify's value is shown with a grey ring and the word "estimated": its answer
  does not tell a posted limit from the default for the road class.
- **Cameras:** not implemented.
- All of these are shared community servers: fine for development, replace with your own before release.

Still needed before a public release: switching services without an app update (Nominatim's
policy), a contact e-mail address on the project page and store entry (FOSSGIS terms), and the full
licence texts of the bundled libraries inside the app.

## What has and has not been checked

- Unit tests cover the engine, the Valhalla and OSRM conversions (against recorded real
  responses), the Photon and Nominatim clients, both fallback wrappers and the band update policy.
- The whole flow (search, route preview, simulated trip, arrival, recents, settings) was run in a
  browser against live Valhalla and OpenFreeMap. Photon could not be reached from that machine.
- The release APK starts and runs on the owner's phone.
- Photon search works on the owner's phone (1.4.0).
- Version 1.5.0 (new map style, direction arrow, closer camera, estimated limits, Geoapify) was run
  in the browser build against the live services; it has not been run on a phone or a band yet.
- The band app installer worked on the owner's phone and Band 11 (1.6.1).
- The band link and a real GPS trip were seen working on the owner's phone and band with earlier
  versions.
- **Not checked:** navigation with the phone locked (`modules/trip-service`, 1.7.0). It compiles and the
  TypeScript side is tested; it has not run on a phone yet.
