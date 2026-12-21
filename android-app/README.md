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
| `src/app/` | Screens (Expo Router): home, search, pick on map, route preview, navigate, settings |
| `src/navigation-engine/` | Pure TypeScript: route snapping, step tracking, alerts, off-route detection, arrival, trip simulator, band update policy. No UI or network imports |
| `src/services/` | Adapters behind interfaces: `RoutingProvider` (OSRM), `GeocodingProvider` (Nominatim), `LocationProvider` (device, simulated), `BandConnectionManager` |
| `src/features/navigation/` | Trip session (engine + location + rerouting + band) and route planning |
| `src/store/` | Zustand: saved settings and recent places; in-memory trip state |
| `modules/band-link/` | Kotlin Expo module around Xiaomi's `xms-wearable` SDK (fetched by `fetch-sdk.sh`, not committed) |
| `src/components/` | Map (`MapView.tsx` native MapLibre, `MapView.web.tsx` MapLibre GL JS), UI parts |
| `src/i18n/` | Turkish (default) and English (on a device set to English) strings |
| `tools/gen_icons.py` | Draws the app icons |
| `src/config/` | Service URLs, map style, defaults |

## Services and their limits

- **Map tiles:** OpenFreeMap dark style (OpenStreetMap data). Attribution is shown on the map.
- **Routing:** `routing.openstreetmap.de` (OSRM car, bike and foot profiles). A shared community
  server: fine for development, replace with your own before release.
- **Search:** public Nominatim. Its policy allows one request a second and forbids
  search-as-you-type, so the app searches when the query is submitted and caches results.
- **Speed limits and cameras:** not implemented. OSRM does not return them.

## What has and has not been checked

- Unit tests cover the engine, the OSRM conversion (against a recorded real response), the band
  update policy and the Nominatim client.
- The whole flow (search, route preview, simulated trip, arrival, recents, settings) was run in a
  browser against the live services.
- The release APK starts and runs on the owner's phone.
- **Not checked:** a real trip with GPS, the band link, behaviour in the background. Navigation
  currently runs only while the app is on screen.
